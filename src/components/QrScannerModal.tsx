import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useState } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { extractMacFromQr } from '../protocol/jbdProtocol';
import { COLORS } from '../theme/colors';

interface QrScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onMacScanned: (mac: string, rawPayload: string) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  visible,
  onClose,
  onMacScanned,
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [lastRaw, setLastRaw] = useState<string | null>(null);

  const handleBarcode = ({ data }: { data: string }) => {
    const mac = extractMacFromQr(data);
    if (mac) {
      setLastRaw(null);
      onMacScanned(mac, data);
      onClose();
    } else {
      setLastRaw(data);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Text style={styles.title}>Scan JBD BMS QR Sticker</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        {!permission ? (
          <View style={styles.center}>
            <Text style={styles.infoText}>Checking camera permission...</Text>
          </View>
        ) : !permission.granted ? (
          <View style={styles.center}>
            <Text style={styles.infoText}>
              Camera access is needed to scan the "Second step" QR code on your
              JBD battery sticker.
            </Text>
            <TouchableOpacity
              style={styles.permBtn}
              onPress={() => void requestPermission()}
            >
              <Text style={styles.permBtnText}>Grant Camera Permission</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarcode}
            />
            <View style={styles.overlay}>
              <View style={styles.reticle} />
              <Text style={styles.hint}>
                Point at the "JBD BMS APP scan to add device" QR code
              </Text>
              {lastRaw ? (
                <Text style={styles.warn}>
                  QR read ({lastRaw.slice(0, 32)}...) — no BLE MAC found inside
                </Text>
              ) : null}
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topBar: {
    paddingTop: 52,
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.cardElevated,
  },
  closeText: {
    color: COLORS.cyan,
    fontWeight: '600',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  infoText: {
    color: COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 15,
    marginBottom: 16,
  },
  permBtn: {
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  permBtnText: {
    color: COLORS.onPrimary,
    fontWeight: '700',
  },
  cameraWrap: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    padding: 24,
  },
  reticle: {
    width: 220,
    height: 220,
    borderWidth: 2,
    borderColor: COLORS.cyan,
    borderRadius: 16,
    marginBottom: 20,
  },
  hint: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    backgroundColor: 'rgba(11,17,30,0.8)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  warn: {
    marginTop: 10,
    color: COLORS.amber,
    fontSize: 12,
    backgroundColor: 'rgba(11,17,30,0.85)',
    padding: 8,
    borderRadius: 6,
  },
});
