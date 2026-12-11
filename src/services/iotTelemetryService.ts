import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BmsBasicInfo,
  BmsCellInfo,
  BmsConnectionMode,
  BmsTelemetryPayload,
  IoTConfig,
} from '../protocol/types';

const IOT_QUEUE_STORAGE_KEY = 'jbd_bms_iot_queue_v1';
const MAX_QUEUED_PAYLOADS = 500;

export function buildTelemetryPayload(params: {
  deviceId: string;
  macAddress: string;
  model: string;
  source: BmsConnectionMode;
  basicInfo: BmsBasicInfo;
  cellInfo: BmsCellInfo | null;
}): BmsTelemetryPayload {
  const { deviceId, macAddress, model, source, basicInfo, cellInfo } = params;
  return {
    deviceId,
    macAddress,
    model: model || 'JBD Smart BMS',
    source,
    timestamp: new Date().toISOString(),
    pack: {
      voltageV: basicInfo.totalVoltageV,
      currentA: basicInfo.currentA,
      powerW: basicInfo.powerW,
      socPercent: basicInfo.socPercent,
      residualCapacityAh: basicInfo.residualCapacityAh,
      nominalCapacityAh: basicInfo.nominalCapacityAh,
      cycles: basicInfo.cycles,
      chargeMosEnabled: basicInfo.chargeMosEnabled,
      dischargeMosEnabled: basicInfo.dischargeMosEnabled,
      heatingActive: basicInfo.heatingActive,
    },
    cells: cellInfo
      ? {
          count: cellInfo.cellsV.length,
          voltagesV: cellInfo.cellsV,
          minV: cellInfo.minCellV,
          maxV: cellInfo.maxCellV,
          deltaMv: cellInfo.deltaMv,
          balancingCells: basicInfo.balancingCells,
        }
      : null,
    temperaturesC: basicInfo.temperaturesC,
    activeProtections: basicInfo.activeProtections,
  };
}

export class IoTTelemetryService {
  private queue: BmsTelemetryPayload[] = [];
  private loaded = false;

  async loadQueue(): Promise<number> {
    if (this.loaded) return this.queue.length;
    try {
      const raw = await AsyncStorage.getItem(IOT_QUEUE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.queue = parsed;
        }
      }
    } catch {
      this.queue = [];
    }
    this.loaded = true;
    return this.queue.length;
  }

  getQueuedCount(): number {
    return this.queue.length;
  }

  async enqueue(payload: BmsTelemetryPayload): Promise<number> {
    await this.loadQueue();
    this.queue.push(payload);
    if (this.queue.length > MAX_QUEUED_PAYLOADS) {
      this.queue = this.queue.slice(this.queue.length - MAX_QUEUED_PAYLOADS);
    }
    await this.persistQueue();
    return this.queue.length;
  }

  async clearQueue(): Promise<void> {
    this.queue = [];
    this.loaded = true;
    await AsyncStorage.removeItem(IOT_QUEUE_STORAGE_KEY).catch(() => undefined);
  }

  async flush(config: IoTConfig): Promise<{
    sentNow: number;
    remaining: number;
    error: string | null;
  }> {
    await this.loadQueue();
    if (!config.endpointUrl.trim()) {
      return {
        sentNow: 0,
        remaining: this.queue.length,
        error: 'IoT Endpoint URL is empty',
      };
    }

    if (this.queue.length === 0) {
      return { sentNow: 0, remaining: 0, error: null };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      headers['X-API-Key'] = config.apiKey.trim();
    }

    let sentNow = 0;
    try {
      while (this.queue.length > 0) {
        const batch = this.queue.slice(0, 20);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);

        const body =
          batch.length === 1 ? JSON.stringify(batch[0]) : JSON.stringify({ records: batch });

        const response = await fetch(config.endpointUrl.trim(), {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }

        this.queue.splice(0, batch.length);
        sentNow += batch.length;
      }

      await this.persistQueue();
      return { sentNow, remaining: this.queue.length, error: null };
    } catch (err) {
      await this.persistQueue();
      return {
        sentNow,
        remaining: this.queue.length,
        error: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  async testConnection(
    config: IoTConfig
  ): Promise<{ ok: boolean; message: string }> {
    if (!config.endpointUrl.trim()) {
      return { ok: false, message: 'Please enter an IoT Endpoint URL first.' };
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (config.apiKey.trim()) {
        headers.Authorization = `Bearer ${config.apiKey.trim()}`;
        headers['X-API-Key'] = config.apiKey.trim();
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(config.endpointUrl.trim(), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ping: true,
          source: 'jbd-bms-app',
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        return { ok: false, message: `Server returned HTTP ${res.status}` };
      }
      return { ok: true, message: `Connected (HTTP ${res.status})` };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }

  private async persistQueue(): Promise<void> {
    await AsyncStorage.setItem(
      IOT_QUEUE_STORAGE_KEY,
      JSON.stringify(this.queue)
    ).catch(() => undefined);
  }
}
