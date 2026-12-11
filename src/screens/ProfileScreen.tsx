import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { DriverRequestItem } from '../protocol/types';
import {
  DEFAULT_DRIVER_TERMS,
  fetchDriverRequests,
  fetchTermsAndConditions,
  getTermsAcceptanceStorageKey,
  submitDriverRequest,
  TermsContent,
} from '../services/driverSyncService';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DEFAULT_USER_IMAGE = require('../../assets/user-profile.jpg');

const SUPPORT_WHATSAPP_DIGITS = '918637618642';
const REQUESTS_STORAGE_KEY = 'slick_driver_requests_v1';

const SERVICE_OPTIONS = [
  'General Service',
  'Battery Issue',
  'Charger Issue',
  'Tyre / Brake',
  'Motor / Electrical',
  'Other',
] as const;

const LEAVE_REASONS = [
  'Personal',
  'Medical',
  'Family',
  'Other',
] as const;

interface ProfileScreenProps {
  onGoToIoT?: () => void;
  onLogout?: () => void;
  onSubPageChange?: (isSubPage: boolean) => void;
}

function addDaysYmd(baseYmd: string, days: number): string {
  const parts = baseYmd.split('-').map(Number);
  const dt =
    parts.length === 3
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayYmd(): string {
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDate(ymd?: string): string {
  if (!ymd) return '—';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  onLogout,
  onSubPageChange,
}) => {
  const { settings, theme, updateSettings } = useBms();
  const isDark = settings.themeMode !== 'light';
  const styles = useMemo(() => createStyles(theme, isDark), [theme, isDark]);

  const synced = settings.syncedDriver;
  const displayName = (settings.ownerName || '').trim() || 'Slick Driver';
  const displayPhone = (settings.ownerPhone || '').trim() || 'Not provided';
  const displayEmail = (synced?.email || '').trim() || 'Not added';
  const isPhoneVerified = synced?.otpVerified !== false;

  const storageKey = `${REQUESTS_STORAGE_KEY}_${(settings.ownerPhone || 'default').replace(/\D/g, '')}`;

  const [pageView, setPageView] = useState<
    'main' | 'service' | 'serviceForm' | 'leave' | 'leaveForm' | 'terms'
  >('main');
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [termsData, setTermsData] = useState<TermsContent>(DEFAULT_DRIVER_TERMS);
  const [termsLoading, setTermsLoading] = useState(false);
  const [termsAcceptedAt, setTermsAcceptedAt] = useState<string | null>(null);

  useEffect(() => {
    onSubPageChange?.(pageView !== 'main');
    return () => {
      onSubPageChange?.(false);
    };
  }, [pageView, onSubPageChange]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(
          getTermsAcceptanceStorageKey(settings.ownerPhone)
        );
        if (active && raw) {
          const parsed = JSON.parse(raw) as {
            accepted?: boolean;
            acceptedAt?: string;
          };
          if (parsed?.accepted && parsed?.acceptedAt) {
            setTermsAcceptedAt(parsed.acceptedAt);
          }
        }
      } catch {
        // Ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [settings.ownerPhone]);

  useEffect(() => {
    if (pageView !== 'terms') return;
    let active = true;
    setTermsLoading(true);
    (async () => {
      try {
        const latest = await fetchTermsAndConditions(settings.adminSyncUrl);
        if (active) setTermsData(latest);
      } finally {
        if (active) setTermsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [pageView, settings.adminSyncUrl]);
  const [requests, setRequests] = useState<DriverRequestItem[]>([]);

  // Service request form state
  const [serviceOption, setServiceOption] = useState<string>('General Service');
  const [serviceNote, setServiceNote] = useState('');
  const [serviceError, setServiceError] = useState<string | null>(null);

  // Leave request form state
  const [leaveFromDate, setLeaveFromDate] = useState<string>(() =>
    addDaysYmd(getTodayYmd(), 1)
  );
  const [leaveToDate, setLeaveToDate] = useState<string>(() =>
    addDaysYmd(getTodayYmd(), 1)
  );
  const [leaveReason, setLeaveReason] = useState<string>('Personal');
  const [leaveNote, setLeaveNote] = useState('');
  const [leaveError, setLeaveError] = useState<string | null>(null);

  // Confirmation popup modal
  const [confirmPopup, setConfirmPopup] = useState<{
    title: string;
    message: string;
  } | null>(null);

  const syncRequestsFromServer = React.useCallback(async () => {
    setRequestsLoading(true);
    try {
      const [localRaw, remote] = await Promise.all([
        AsyncStorage.getItem(storageKey).catch(() => null),
        fetchDriverRequests(settings.ownerPhone, settings.adminSyncUrl).catch(
          () => [] as DriverRequestItem[]
        ),
      ]);
      const localList: DriverRequestItem[] = localRaw
        ? (JSON.parse(localRaw) as DriverRequestItem[])
        : [];
      const byId = new Map<string, DriverRequestItem>();
      for (const item of Array.isArray(localList) ? localList : []) {
        if (item?.id) byId.set(item.id, item);
      }
      // Remote (admin-reviewed) status overrides local
      for (const item of remote) {
        if (item?.id) byId.set(item.id, item);
      }
      const merged = Array.from(byId.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      setRequests(merged);
      void AsyncStorage.setItem(storageKey, JSON.stringify(merged)).catch(
        () => undefined
      );
    } catch {
      // Ignore storage/network errors
    } finally {
      setRequestsLoading(false);
    }
  }, [storageKey, settings.ownerPhone, settings.adminSyncUrl]);

  useEffect(() => {
    void syncRequestsFromServer();
  }, [syncRequestsFromServer]);

  useEffect(() => {
    if (pageView === 'service' || pageView === 'leave') {
      void syncRequestsFromServer();
    }
  }, [pageView, syncRequestsFromServer]);

  const persistRequest = async (item: DriverRequestItem) => {
    setRequests((prev) => {
      const next = [item, ...prev.filter((x) => x.id !== item.id)];
      void AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(
        () => undefined
      );
      return next;
    });
  };

  const handleSubmitService = async () => {
    const trimmed = serviceNote.trim();
    if (serviceOption === 'Other' && !trimmed) {
      setServiceError('Please mention your service issue manually.');
      return;
    }
    setServiceError(null);
    setSubmittingRequest(true);
    const createdAt = new Date().toISOString();
    const id = `svc-${Date.now()}`;
    const localItem: DriverRequestItem = {
      id,
      kind: 'service',
      title: serviceOption,
      details: trimmed || undefined,
      status: 'Pending',
      createdAt,
    };
    await persistRequest(localItem);
    const savedRemote = await submitDriverRequest(
      {
        id,
        kind: 'service',
        driverId: synced?.driverUuid,
        slickDriverId: synced?.driverId,
        driverName: displayName,
        driverPhone: displayPhone,
        driverEmail: synced?.email,
        vehicleRegNo:
          synced?.assignedVehicle?.registrationNumber || settings.vehiclePlate,
        title: serviceOption,
        details: trimmed || undefined,
        createdAt,
      },
      settings.adminSyncUrl
    );
    if (savedRemote) {
      await persistRequest(savedRemote);
    }
    setSubmittingRequest(false);
    setServiceOption('General Service');
    setServiceNote('');
    setPageView('service');
    setConfirmPopup({
      title: 'Service Request Submitted',
      message: 'Our team will contact you soon.',
    });
  };

  const handleSubmitLeave = async () => {
    const from = leaveFromDate.trim();
    const to = leaveToDate.trim() || from;
    const trimmed = leaveNote.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      setLeaveError('Please select valid From and To dates (YYYY-MM-DD).');
      return;
    }
    if (to < from) {
      setLeaveError('To date cannot be earlier than From date.');
      return;
    }
    if (leaveReason === 'Other' && !trimmed) {
      setLeaveError('Please mention your leave reason manually.');
      return;
    }
    setLeaveError(null);
    setSubmittingRequest(true);
    const createdAt = new Date().toISOString();
    const id = `lve-${Date.now()}`;
    const localItem: DriverRequestItem = {
      id,
      kind: 'leave',
      title: leaveReason,
      details: trimmed || undefined,
      fromDate: from,
      toDate: to,
      status: 'Pending',
      createdAt,
    };
    await persistRequest(localItem);
    const savedRemote = await submitDriverRequest(
      {
        id,
        kind: 'leave',
        driverId: synced?.driverUuid,
        slickDriverId: synced?.driverId,
        driverName: displayName,
        driverPhone: displayPhone,
        driverEmail: synced?.email,
        vehicleRegNo:
          synced?.assignedVehicle?.registrationNumber || settings.vehiclePlate,
        title: leaveReason,
        details: trimmed || undefined,
        fromDate: from,
        toDate: to,
        createdAt,
      },
      settings.adminSyncUrl
    );
    if (savedRemote) {
      await persistRequest(savedRemote);
    }
    setSubmittingRequest(false);
    setLeaveReason('Personal');
    setLeaveNote('');
    setPageView('leave');
    setConfirmPopup({
      title: 'Leave Request Submitted',
      message: 'Our team will contact you soon.',
    });
  };

  const handleOpenWhatsAppSupport = () => {
    const text = encodeURIComponent(
      `Hi Slick Support, I need assistance.\nDriver: ${displayName}\nPhone: ${displayPhone}${synced?.driverId ? `\nID: ${synced.driverId}` : ''}`
    );
    const url = `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}?text=${text}`;
    void Linking.openURL(url).catch(() => undefined);
  };

  const serviceList = useMemo(
    () => requests.filter((r) => r.kind === 'service'),
    [requests]
  );
  const leaveList = useMemo(
    () => requests.filter((r) => r.kind === 'leave'),
    [requests]
  );
  const serviceCount = serviceList.length;
  const leaveCount = leaveList.length;

  const renderRequestCard = (item: DriverRequestItem) => {
    const badge = getStatusBadgeStyle(item.status);
    return (
      <View key={item.id} style={styles.requestItemCard}>
        <View style={styles.requestTopRow}>
          <View style={styles.requestTypeRow}>
            <Ionicons
              name={
                item.kind === 'service'
                  ? 'construct-outline'
                  : 'calendar-outline'
              }
              size={14}
              color={theme.textSecondary}
            />
            <Text style={styles.requestTypeTag}>
              {item.kind === 'service' ? 'Service' : 'Leave'}
            </Text>
          </View>

          <View style={[styles.reqStatusPill, { backgroundColor: badge.bg }]}>
            <Text style={[styles.reqStatusText, { color: badge.text }]}>
              {item.status.toUpperCase()}
            </Text>
          </View>
        </View>

        <Text style={styles.requestTitle}>{item.title}</Text>

        {item.kind === 'leave' && item.fromDate ? (
          <Text style={styles.requestDates}>
            Dates: {formatShortDate(item.fromDate)}
            {item.toDate && item.toDate !== item.fromDate
              ? ` – ${formatShortDate(item.toDate)}`
              : ''}
          </Text>
        ) : null}

        {item.details ? (
          <Text style={styles.requestNotes}>{item.details}</Text>
        ) : null}

        {item.adminNote ? (
          <View style={styles.adminNoteBox}>
            <Text style={styles.adminNoteLabel}>Admin Note:</Text>
            <Text style={styles.adminNoteText}>{item.adminNote}</Text>
          </View>
        ) : null}

        <Text style={styles.requestTimestamp}>
          Requested on {formatShortDate(item.createdAt)}
        </Text>
      </View>
    );
  };

  const getStatusBadgeStyle = (st: DriverRequestItem['status']) => {
    if (st === 'Approved' || st === 'Completed') {
      return {
        bg: isDark ? '#14331D' : '#DCFCE7',
        text: isDark ? '#4ADE80' : '#15803D',
      };
    }
    if (st === 'Rejected') {
      return {
        bg: isDark ? '#3B1219' : '#FEE2E2',
        text: isDark ? '#FCA5A5' : '#DC2626',
      };
    }
    if (st === 'In Progress') {
      return {
        bg: isDark ? '#1E293B' : '#DBEAFE',
        text: isDark ? '#93C5FD' : '#1D4ED8',
      };
    }
    return {
      bg: isDark ? '#382B0C' : '#FEF3C7',
      text: isDark ? '#FBBF24' : '#B45309',
    };
  };

  // ============================================================================
  // SUB-PAGE 1A: SERVICE REQUESTS LIST + CTA TO REQUEST NEW PAGE
  // ============================================================================
  if (pageView === 'service') {
    return (
      <View style={styles.screen}>
        <View style={styles.subHeaderBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => setPageView('main')}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.subHeaderTitle}>Service Requests</Text>
          <TouchableOpacity
            style={styles.headerCtaBtn}
            onPress={() => {
              setServiceError(null);
              setPageView('serviceForm');
            }}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={16} color="#111827" />
            <Text style={styles.headerCtaText}>Request</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <TouchableOpacity
            style={styles.submitCta}
            onPress={() => {
              setServiceError(null);
              setPageView('serviceForm');
            }}
            activeOpacity={0.85}
          >
            <Ionicons name="construct-outline" size={18} color="#111827" />
            <Text style={styles.submitCtaText}>Request New Service</Text>
          </TouchableOpacity>

          <View style={styles.requestsHeaderRow}>
            <Text style={styles.requestsHeading}>Your Service Requests</Text>
            {requestsLoading ? (
              <ActivityIndicator size="small" color="#84CC16" />
            ) : (
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{serviceCount} total</Text>
              </View>
            )}
          </View>

          {serviceList.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.emptyText}>
                No service requests submitted yet. Tap &quot;Request New Service&quot; above to raise one.
              </Text>
            </View>
          ) : (
            serviceList.map(renderRequestCard)
          )}
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUB-PAGE 1B: NEW SERVICE REQUEST CREATION PAGE
  // ============================================================================
  if (pageView === 'serviceForm') {
    return (
      <View style={styles.screen}>
        <View style={styles.subHeaderBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              setServiceError(null);
              setPageView('service');
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.subHeaderTitle}>Request Service</Text>
          <View style={styles.backBtnSpacer} />
        </View>

        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.formSectionTitle}>Select Service Type</Text>
            <Text style={styles.formSectionSub}>
              Choose a service option or select Other to mention manually.
            </Text>

            <View style={styles.chipsGrid}>
              {SERVICE_OPTIONS.map((opt) => {
                const active = serviceOption === opt;
                return (
                  <TouchableOpacity
                    key={opt}
                    style={[styles.optionChip, active && styles.optionChipActive]}
                    onPress={() => {
                      setServiceOption(opt);
                      setServiceError(null);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        active && styles.optionChipTextActive,
                      ]}
                    >
                      {opt}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.inputLabel}>
              {serviceOption === 'Other'
                ? 'Mention Service Issue (Required)'
                : 'Additional Details (Optional)'}
            </Text>
            <TextInput
              style={styles.textArea}
              value={serviceNote}
              onChangeText={(txt) => {
                setServiceNote(txt);
                if (serviceError) setServiceError(null);
              }}
              placeholder={
                serviceOption === 'Other'
                  ? 'Describe the issue you are facing...'
                  : 'Add any extra details for our service team...'
              }
              placeholderTextColor={theme.textMuted}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />

            {serviceError ? (
              <Text style={styles.formError}>{serviceError}</Text>
            ) : null}
          </View>

          <TouchableOpacity
            style={styles.submitCta}
            disabled={submittingRequest}
            onPress={() => void handleSubmitService()}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark-circle" size={18} color="#111827" />
            <Text style={styles.submitCtaText}>
              {submittingRequest ? 'Submitting...' : 'Submit Service Request'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUB-PAGE 2A: LEAVE REQUESTS LIST + CTA TO REQUEST NEW PAGE
  // ============================================================================
  if (pageView === 'leave') {
    return (
      <View style={styles.screen}>
        <View style={styles.subHeaderBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => setPageView('main')}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.subHeaderTitle}>Leave Requests</Text>
          <TouchableOpacity
            style={styles.headerCtaBtn}
            onPress={() => {
              setLeaveError(null);
              setPageView('leaveForm');
            }}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={16} color="#111827" />
            <Text style={styles.headerCtaText}>Request</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <TouchableOpacity
            style={styles.submitCta}
            onPress={() => {
              setLeaveError(null);
              setPageView('leaveForm');
            }}
            activeOpacity={0.85}
          >
            <Ionicons name="calendar-outline" size={18} color="#111827" />
            <Text style={styles.submitCtaText}>Request New Leave</Text>
          </TouchableOpacity>

          <View style={styles.requestsHeaderRow}>
            <Text style={styles.requestsHeading}>Your Leave Requests</Text>
            {requestsLoading ? (
              <ActivityIndicator size="small" color="#84CC16" />
            ) : (
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{leaveCount} total</Text>
              </View>
            )}
          </View>

          {leaveList.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.emptyText}>
                No leave requests submitted yet. Tap &quot;Request New Leave&quot; above to apply.
              </Text>
            </View>
          ) : (
            leaveList.map(renderRequestCard)
          )}
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUB-PAGE 2B: NEW LEAVE REQUEST CREATION PAGE
  // ============================================================================
  if (pageView === 'leaveForm') {
    const today = getTodayYmd();
    const tomorrow = addDaysYmd(today, 1);
    return (
      <View style={styles.screen}>
        <View style={styles.subHeaderBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              setLeaveError(null);
              setPageView('leave');
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.subHeaderTitle}>Request Leave</Text>
          <View style={styles.backBtnSpacer} />
        </View>

        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.formSectionTitle}>Select Leave Dates</Text>
            <Text style={styles.formSectionSub}>
              Pick a quick preset or adjust the From and To dates below.
            </Text>

            <View style={styles.chipsGrid}>
              {[
                { label: 'Today', from: today, to: today },
                { label: 'Tomorrow', from: tomorrow, to: tomorrow },
                {
                  label: '2 Days',
                  from: tomorrow,
                  to: addDaysYmd(tomorrow, 1),
                },
                {
                  label: '3 Days',
                  from: tomorrow,
                  to: addDaysYmd(tomorrow, 2),
                },
              ].map((preset) => {
                const active =
                  leaveFromDate === preset.from && leaveToDate === preset.to;
                return (
                  <TouchableOpacity
                    key={preset.label}
                    style={[styles.optionChip, active && styles.optionChipActive]}
                    onPress={() => {
                      setLeaveFromDate(preset.from);
                      setLeaveToDate(preset.to);
                      setLeaveError(null);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        active && styles.optionChipTextActive,
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.datePickerRow}>
              <View style={styles.dateBox}>
                <Text style={styles.dateBoxLabel}>FROM DATE</Text>
                <TextInput
                  style={styles.dateInput}
                  value={leaveFromDate}
                  onChangeText={setLeaveFromDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={theme.textMuted}
                />
                <View style={styles.dateStepperRow}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => {
                      const next = addDaysYmd(leaveFromDate, -1);
                      setLeaveFromDate(next);
                      if (leaveToDate < next) setLeaveToDate(next);
                    }}
                  >
                    <Ionicons name="remove" size={14} color={theme.textPrimary} />
                  </TouchableOpacity>
                  <Text style={styles.datePretty}>
                    {formatShortDate(leaveFromDate)}
                  </Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => {
                      const next = addDaysYmd(leaveFromDate, 1);
                      setLeaveFromDate(next);
                      if (leaveToDate < next) setLeaveToDate(next);
                    }}
                  >
                    <Ionicons name="add" size={14} color={theme.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.dateBox}>
                <Text style={styles.dateBoxLabel}>TO DATE</Text>
                <TextInput
                  style={styles.dateInput}
                  value={leaveToDate}
                  onChangeText={setLeaveToDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={theme.textMuted}
                />
                <View style={styles.dateStepperRow}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => {
                      const next = addDaysYmd(leaveToDate, -1);
                      setLeaveToDate(next < leaveFromDate ? leaveFromDate : next);
                    }}
                  >
                    <Ionicons name="remove" size={14} color={theme.textPrimary} />
                  </TouchableOpacity>
                  <Text style={styles.datePretty}>
                    {formatShortDate(leaveToDate)}
                  </Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setLeaveToDate(addDaysYmd(leaveToDate, 1))}
                  >
                    <Ionicons name="add" size={14} color={theme.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            <Text style={[styles.formSectionTitle, { marginTop: 6 }]}>
              Reason for Leave
            </Text>
            <View style={styles.chipsGrid}>
              {LEAVE_REASONS.map((reason) => {
                const active = leaveReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    style={[styles.optionChip, active && styles.optionChipActive]}
                    onPress={() => {
                      setLeaveReason(reason);
                      setLeaveError(null);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        active && styles.optionChipTextActive,
                      ]}
                    >
                      {reason}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.inputLabel}>
              {leaveReason === 'Other'
                ? 'Mention Reason (Required)'
                : 'Note (Optional)'}
            </Text>
            <TextInput
              style={styles.textArea}
              value={leaveNote}
              onChangeText={(txt) => {
                setLeaveNote(txt);
                if (leaveError) setLeaveError(null);
              }}
              placeholder={
                leaveReason === 'Other'
                  ? 'Mention your reason for leave...'
                  : 'Add any note for your hub manager...'
              }
              placeholderTextColor={theme.textMuted}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />

            {leaveError ? (
              <Text style={styles.formError}>{leaveError}</Text>
            ) : null}
          </View>

          <TouchableOpacity
            style={styles.submitCta}
            disabled={submittingRequest}
            onPress={() => void handleSubmitLeave()}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark-circle" size={18} color="#111827" />
            <Text style={styles.submitCtaText}>
              {submittingRequest ? 'Submitting...' : 'Submit Leave Request'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUB-PAGE 3: TERMS & CONDITIONS (Shows Accepted Status + Date + Latest Admin Content)
  // ============================================================================
  if (pageView === 'terms') {
    const acceptedDateLabel = termsAcceptedAt
      ? new Date(termsAcceptedAt).toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—';

    return (
      <View style={styles.screen}>
        <View style={styles.subHeaderBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => setPageView('main')}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.subHeaderTitle}>Terms &amp; Conditions</Text>
          <View style={styles.backBtnSpacer} />
        </View>

        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {/* Accepted Banner */}
          <View style={styles.termsAcceptedCard}>
            <View style={styles.termsAcceptedIcon}>
              <Ionicons name="checkmark-circle" size={22} color="#16A34A" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.termsAcceptedTitle}>
                {termsAcceptedAt ? 'Accepted' : 'Pending Acceptance'}
              </Text>
              <Text style={styles.termsAcceptedDate}>
                {termsAcceptedAt
                  ? `Accepted on ${acceptedDateLabel}`
                  : 'Not accepted yet'}
              </Text>
            </View>
          </View>

          {/* Terms Content from Slick Admin */}
          <View style={styles.card}>
            <Text style={styles.termsContentTitle}>{termsData.title}</Text>
            {termsData.updatedAt ? (
              <Text style={styles.termsUpdatedLabel}>
                Updated {formatShortDate(termsData.updatedAt)}
              </Text>
            ) : null}

            {termsLoading ? (
              <View style={styles.termsLoadingRow}>
                <ActivityIndicator size="small" color={theme.textPrimary} />
                <Text style={styles.termsLoadingText}>
                  Syncing latest terms...
                </Text>
              </View>
            ) : (
              <Text style={styles.termsBodyText}>{termsData.content}</Text>
            )}
          </View>
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // MAIN PROFILE VIEW (Read-Only Basic Details + Actions + Requests + Support)
  // ============================================================================
  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. READ-ONLY DRIVER INFO (Name, Verified Mobile Number, Email) */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={styles.avatarRing}>
              <Image
                source={
                  settings.ownerImageUri
                    ? { uri: settings.ownerImageUri }
                    : DEFAULT_USER_IMAGE
                }
                style={styles.avatarPhoto}
                resizeMode="cover"
              />
            </View>

            <View style={styles.heroMeta}>
              <View style={styles.nameRow}>
                <Text style={styles.ownerName} numberOfLines={1}>
                  {displayName}
                </Text>
                {synced?.driverId ? (
                  <View style={styles.driverIdBadge}>
                    <Text style={styles.driverIdText}>{synced.driverId}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.subMetaRow}>
                <Ionicons
                  name="call-outline"
                  size={13}
                  color={theme.textSecondary}
                />
                <Text style={styles.ownerSub} numberOfLines={1}>
                  {displayPhone}
                </Text>
                {isPhoneVerified ? (
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="checkmark-circle" size={11} color="#15803D" />
                    <Text style={styles.verifiedBadgeText}>Verified</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.subMetaRow}>
                <Ionicons
                  name="mail-outline"
                  size={13}
                  color={theme.textSecondary}
                />
                <Text style={styles.ownerSub} numberOfLines={1}>
                  {displayEmail}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 2. SECURITY DEPOSIT CARD (Above Service Requests) */}
        <View style={styles.depositCard}>
          <View style={styles.depositTopRow}>
            <View style={styles.depositTitleRow}>
              <View style={styles.actionIconBox}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={19}
                  color={isDark ? '#C8F23A' : '#3F6212'}
                />
              </View>
              <View>
                <Text style={styles.actionTitle}>Security Deposit</Text>
                <Text style={styles.depositAmountText}>
                  ₹{Number(synced?.depositAmountInr ?? 5000).toLocaleString('en-IN')}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.reqStatusPill,
                {
                  backgroundColor:
                    (synced?.depositStatus || 'Pending') === 'Paid'
                      ? isDark
                        ? '#14331D'
                        : '#DCFCE7'
                      : (synced?.depositStatus || 'Pending') === 'Skipped'
                        ? isDark
                          ? '#1E293B'
                          : '#F1F5F9'
                        : isDark
                          ? '#362B0B'
                          : '#FEF3C7',
                },
              ]}
            >
              <Text
                style={[
                  styles.reqStatusText,
                  {
                    color:
                      (synced?.depositStatus || 'Pending') === 'Paid'
                        ? isDark
                          ? '#4ADE80'
                          : '#15803D'
                        : (synced?.depositStatus || 'Pending') === 'Skipped'
                          ? theme.textSecondary
                          : isDark
                            ? '#FCD34D'
                            : '#B45309',
                  },
                ]}
              >
                {(synced?.depositStatus || 'Pending').toUpperCase()}
              </Text>
            </View>
          </View>
          <Text style={styles.depositMetaText}>
            {(synced?.depositStatus || 'Pending') === 'Paid'
              ? `Collected via ${synced?.depositPaymentMethod || 'Razorpay'}${
                  synced?.depositTransactionRef
                    ? ` • Ref: ${synced.depositTransactionRef}`
                    : ''
                }${
                  synced?.depositPaidAt
                    ? ` • ${formatShortDate(synced.depositPaidAt)}`
                    : ''
                }`
              : (synced?.depositStatus || 'Pending') === 'Skipped'
                ? 'Security deposit marked skipped by admin.'
                : 'Security deposit payment is pending.'}
          </Text>
        </View>

        {/* 3. REQUEST ACTIONS: Service Requests & Leave Requests (Lists live inside each page) */}
        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => setPageView('service')}
          activeOpacity={0.85}
        >
          <View style={styles.actionIconBox}>
            <Ionicons
              name="construct-outline"
              size={19}
              color={theme.textPrimary}
            />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>Request Service</Text>
            <Text style={styles.actionSub}>
              {serviceCount > 0
                ? `${serviceCount} request${serviceCount === 1 ? '' : 's'} • View status or raise new`
                : 'General service, battery, or raise a request'}
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={theme.textSecondary}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => setPageView('leave')}
          activeOpacity={0.85}
        >
          <View style={styles.actionIconBox}>
            <Ionicons
              name="calendar-outline"
              size={19}
              color={theme.textPrimary}
            />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>Request Leave</Text>
            <Text style={styles.actionSub}>
              {leaveCount > 0
                ? `${leaveCount} request${leaveCount === 1 ? '' : 's'} • View status or apply for leave`
                : 'View leave history or apply for leave'}
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={theme.textSecondary}
          />
        </TouchableOpacity>

        {/* 4. HELP & SUPPORT (WhatsApp Redirect) */}
        <TouchableOpacity
          style={styles.actionCard}
          onPress={handleOpenWhatsAppSupport}
          activeOpacity={0.85}
        >
          <View style={styles.whatsappIconBox}>
            <Ionicons name="logo-whatsapp" size={20} color="#16A34A" />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>Help &amp; Support</Text>
            <Text style={styles.actionSub}>
              Chat on WhatsApp • +91 86376 18642
            </Text>
          </View>
          <Ionicons
            name="open-outline"
            size={18}
            color={theme.textSecondary}
          />
        </TouchableOpacity>

        {/* 5. TERMS & CONDITIONS */}
        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => setPageView('terms')}
          activeOpacity={0.85}
        >
          <View style={styles.actionIconBox}>
            <Ionicons
              name="document-text-outline"
              size={19}
              color={theme.textPrimary}
            />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>Terms &amp; Conditions</Text>
            <Text style={styles.actionSub}>
              {termsAcceptedAt
                ? `Accepted on ${formatShortDate(termsAcceptedAt)}`
                : 'View Terms & Conditions'}
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={theme.textSecondary}
          />
        </TouchableOpacity>

        {/* 5. APPEARANCE (Dark / Light Mode) */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconBox}>
              <Ionicons
                name={isDark ? 'moon-outline' : 'sunny-outline'}
                size={15}
                color={theme.textPrimary}
              />
            </View>
            <Text style={styles.sectionTitle}>Appearance</Text>
          </View>

          <View style={styles.themeTrack}>
            {(
              [
                { key: 'dark', label: 'Dark Mode', icon: 'moon' },
                { key: 'light', label: 'Light Mode', icon: 'sunny' },
              ] as const
            ).map((item) => {
              const active = settings.themeMode === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.themePill, active && styles.themePillActive]}
                  onPress={() => void updateSettings({ themeMode: item.key })}
                  activeOpacity={0.85}
                >
                  <Ionicons
                    name={item.icon}
                    size={14}
                    color={active ? '#111827' : theme.textSecondary}
                  />
                  <Text
                    style={[
                      styles.themePillText,
                      active && styles.themePillTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* 6. LOG OUT */}
        {onLogout ? (
          <TouchableOpacity
            style={styles.logoutBtn}
            onPress={onLogout}
            activeOpacity={0.85}
          >
            <Ionicons name="log-out-outline" size={18} color={theme.redText} />
            <Text style={styles.logoutBtnText}>Log Out / Switch Number</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>

      {/* Confirmation Popup ("Our team will contact you soon") */}
      <Modal
        visible={Boolean(confirmPopup)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmPopup(null)}
      >
        <View style={styles.popupBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setConfirmPopup(null)}
          />
          <View style={styles.popupCard}>
            <View style={styles.popupIconWrap}>
              <Ionicons name="checkmark-circle" size={32} color="#16A34A" />
            </View>
            <Text style={styles.popupTitle}>{confirmPopup?.title}</Text>
            <Text style={styles.popupBody}>{confirmPopup?.message}</Text>
            <TouchableOpacity
              style={styles.popupBtn}
              onPress={() => setConfirmPopup(null)}
              activeOpacity={0.85}
            >
              <Text style={styles.popupBtnText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (theme: ThemePalette, isDark: boolean) => {
  const bodyBg = isDark ? theme.bg : '#F1F5F9';
  const cardBg = isDark ? theme.card : '#FFFFFF';
  const tileBg = isDark ? theme.cardElevated : '#F1F5F9';

  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: bodyBg,
    },
    content: {
      padding: 14,
      gap: 12,
      paddingBottom: 32,
    },
    heroCard: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 16,
      gap: 14,
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
    },
    avatarRing: {
      width: 64,
      height: 64,
      borderRadius: 32,
      borderWidth: 2,
      borderColor: '#C8F23A',
      padding: 2,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    avatarPhoto: {
      width: '100%',
      height: '100%',
      borderRadius: 30,
    },
    heroMeta: {
      flex: 1,
      gap: 4,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    ownerName: {
      color: theme.textPrimary,
      fontSize: 19,
      fontWeight: '800',
      letterSpacing: -0.2,
      flexShrink: 1,
    },
    driverIdBadge: {
      backgroundColor: '#ECFCCB',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    driverIdText: {
      color: '#3F6212',
      fontSize: 10.5,
      fontWeight: '800',
    },
    subMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    ownerSub: {
      color: theme.textSecondary,
      fontSize: 12.5,
      fontWeight: '600',
      flexShrink: 1,
    },
    verifiedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: '#DCFCE7',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 999,
    },
    verifiedBadgeText: {
      color: '#15803D',
      fontSize: 10,
      fontWeight: '800',
    },
    actionCard: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    actionIconBox: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    whatsappIconBox: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: isDark ? '#14331D' : '#DCFCE7',
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionCopy: {
      flex: 1,
      gap: 2,
    },
    actionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    actionSub: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    requestsSection: {
      gap: 10,
      marginTop: 2,
    },
    requestsHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 2,
    },
    requestsHeading: {
      color: theme.textPrimary,
      fontSize: 15.5,
      fontWeight: '800',
    },
    countsRow: {
      flexDirection: 'row',
      gap: 6,
    },
    countPill: {
      backgroundColor: cardBg,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    countPillText: {
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '700',
    },
    requestItemCard: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 14,
      gap: 6,
    },
    requestTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    requestTypeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    requestTypeTag: {
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '700',
    },
    reqStatusPill: {
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 3,
    },
    reqStatusText: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
    requestTitle: {
      color: theme.textPrimary,
      fontSize: 14.5,
      fontWeight: '800',
    },
    requestDates: {
      color: theme.textSecondary,
      fontSize: 12.5,
      fontWeight: '600',
    },
    requestNotes: {
      color: theme.textSecondary,
      fontSize: 12.5,
      lineHeight: 18,
    },
    requestTimestamp: {
      color: theme.textMuted,
      fontSize: 11,
    },
    emptyText: {
      color: theme.textMuted,
      fontSize: 13,
    },
    card: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 16,
      gap: 10,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 2,
    },
    sectionIconBox: {
      width: 28,
      height: 28,
      borderRadius: 9,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    themeTrack: {
      flexDirection: 'row',
      backgroundColor: tileBg,
      borderRadius: 14,
      padding: 4,
      gap: 4,
    },
    themePill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: 10,
    },
    themePillActive: {
      backgroundColor: '#C8F23A',
    },
    themePillText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    themePillTextActive: {
      color: '#111827',
    },
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.redSoft,
      borderRadius: 16,
      paddingVertical: 14,
    },
    logoutBtnText: {
      color: theme.redText,
      fontSize: 14,
      fontWeight: '700',
    },
    // Sub-page headers & forms
    subHeaderBar: {
      backgroundColor: isDark ? '#0B0C0E' : '#FFFFFF',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backBtnSpacer: {
      width: 36,
    },
    subHeaderTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    formSectionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    formSectionSub: {
      color: theme.textSecondary,
      fontSize: 12.5,
      lineHeight: 18,
    },
    chipsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 2,
    },
    optionChip: {
      backgroundColor: tileBg,
      borderRadius: 12,
      paddingHorizontal: 13,
      paddingVertical: 9,
    },
    optionChipActive: {
      backgroundColor: '#C8F23A',
    },
    optionChipText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    optionChipTextActive: {
      color: '#111827',
    },
    inputLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginTop: 4,
    },
    textArea: {
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingVertical: 11,
      color: theme.textPrimary,
      fontSize: 13.5,
      minHeight: 92,
    },
    formError: {
      color: theme.red,
      fontSize: 12.5,
      fontWeight: '700',
    },
    submitCta: {
      backgroundColor: '#C8F23A',
      borderRadius: 16,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    submitCtaText: {
      color: '#111827',
      fontSize: 14.5,
      fontWeight: '800',
    },
    datePickerRow: {
      flexDirection: 'row',
      gap: 10,
    },
    dateBox: {
      flex: 1,
      backgroundColor: tileBg,
      borderRadius: 14,
      padding: 11,
      gap: 6,
    },
    dateBoxLabel: {
      color: theme.textMuted,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.6,
    },
    dateInput: {
      color: theme.textPrimary,
      fontSize: 13,
      fontWeight: '700',
      paddingVertical: 2,
    },
    dateStepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 2,
    },
    stepperBtn: {
      width: 26,
      height: 26,
      borderRadius: 8,
      backgroundColor: cardBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    datePretty: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
    // Confirmation Popup
    popupBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'center',
      padding: 24,
    },
    popupCard: {
      backgroundColor: cardBg,
      borderRadius: 22,
      padding: 22,
      alignItems: 'center',
      gap: 10,
    },
    popupIconWrap: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: '#DCFCE7',
      alignItems: 'center',
      justifyContent: 'center',
    },
    popupTitle: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
      textAlign: 'center',
    },
    popupBody: {
      color: theme.textSecondary,
      fontSize: 13.5,
      textAlign: 'center',
      lineHeight: 20,
    },
    popupBtn: {
      marginTop: 6,
      backgroundColor: '#C8F23A',
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: 32,
      width: '100%',
      alignItems: 'center',
    },
    popupBtnText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    // Terms & Conditions Page
    termsAcceptedCard: {
      backgroundColor: isDark ? '#14331D' : '#DCFCE7',
      borderRadius: 18,
      padding: 15,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    termsAcceptedIcon: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: isDark ? 'rgba(74, 222, 128, 0.16)' : '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    termsAcceptedTitle: {
      color: isDark ? '#4ADE80' : '#15803D',
      fontSize: 14.5,
      fontWeight: '800',
    },
    termsAcceptedDate: {
      color: isDark ? '#BBF7D0' : '#166534',
      fontSize: 12,
      fontWeight: '600',
      marginTop: 2,
    },
    termsContentTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    termsUpdatedLabel: {
      color: theme.textMuted,
      fontSize: 11.5,
      fontWeight: '600',
    },
    termsLoadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
    },
    termsLoadingText: {
      color: theme.textSecondary,
      fontSize: 13,
    },
    termsBodyText: {
      color: theme.textSecondary,
      fontSize: 13.5,
      lineHeight: 22,
      marginTop: 4,
    },
    depositCard: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 14,
      gap: 8,
    },
    depositTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    depositTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    depositAmountText: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '900',
      marginTop: 1,
    },
    depositMetaText: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    headerCtaBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#C8F23A',
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 10,
    },
    headerCtaText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    adminNoteBox: {
      backgroundColor: tileBg,
      borderRadius: 10,
      padding: 9,
      gap: 2,
    },
    adminNoteLabel: {
      color: theme.textMuted,
      fontSize: 10.5,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    adminNoteText: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '600',
    },
  });
};
