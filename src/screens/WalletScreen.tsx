import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const SLICK_CARD_ICON = require('../../assets/slick-card-icon.png');
import { DriverSubscriptionInfo } from '../protocol/types';
import {
  checkSubscriptionRazorpayStatus,
  createSubscriptionRazorpayLink,
} from '../services/driverSyncService';
import {
  buildNextBillingCycle,
  getOverdueDaysCount,
  getRentBannerState,
  refreshSubscriptionPenalty,
} from '../services/subscriptionPenalty';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

const CYCLE_LEDGER_STORAGE_KEY = 'slick_driver_cycle_ledger_v1';

interface CycleLedgerEntry {
  id: string; // `${planId}:${cycleStartDate}:${cycleEndDate}`
  planId: string;
  planName: string;
  cycleScheduleLabel?: string;
  cycleStartDate: string;
  cycleEndDate: string;
  amountInr: number;
  baseAmountInr: number;
  gstAmountInr: number;
  penaltyAmountInr: number;
  status: 'Pending' | 'Paid' | 'Overdue' | 'Waived';
  addedAt: string;
  paidAt?: string;
  paymentMethod?: string;
  transactionRef?: string;
}

interface PendingRazorpaySession {
  paymentLinkId: string;
  shortUrl: string;
  amountInr: number;
  targetEntry: CycleLedgerEntry | null;
  targetSubscription?: DriverSubscriptionInfo | null;
}

function formatReadableDate(ymd?: string): string {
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

function formatReadableDateTime(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface WalletScreenProps {
  onSubPageChange?: (isSubPage: boolean) => void;
}

export const WalletScreen: React.FC<WalletScreenProps> = ({
  onSubPageChange,
}) => {
  const {
    settings,
    theme,
    updateSettings,
    syncDriverFromAdmin,
  } = useBms();
  const isDark = settings.themeMode !== 'light';
  const styles = useMemo(() => createStyles(theme, isDark), [theme, isDark]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const sub: DriverSubscriptionInfo | null = useMemo(
    () =>
      refreshSubscriptionPenalty(
        settings.syncedDriver?.subscription || null,
        new Date(nowMs)
      ),
    [settings.syncedDriver?.subscription, nowMs]
  );

  const [ledger, setLedger] = useState<CycleLedgerEntry[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    onSubPageChange?.(detailsOpen);
    return () => {
      onSubPageChange?.(false);
    };
  }, [detailsOpen, onSubPageChange]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [creatingLink, setCreatingLink] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [rzpSession, setRzpSession] = useState<PendingRazorpaySession | null>(null);
  const verifyingRef = useRef(false);

  const storageKey = `${CYCLE_LEDGER_STORAGE_KEY}_${(settings.ownerPhone || 'default').replace(/\D/g, '')}`;

  // Load persisted cycle ledger for this driver
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        if (active && raw) {
          const parsed = JSON.parse(raw) as CycleLedgerEntry[];
          if (Array.isArray(parsed)) {
            setLedger(parsed);
          }
        }
      } catch {
        // Ignore storage read error
      }
    })();
    return () => {
      active = false;
    };
  }, [storageKey]);

  // Sync current synced subscription cycle into the persistent cycle ledger
  useEffect(() => {
    if (!sub) return;
    const entryId = `${sub.planId}:${sub.cycleStartDate}:${sub.cycleEndDate}`;
    const today = todayYmd();
    const resolvedStatus: CycleLedgerEntry['status'] = sub.paymentStatus;

    setLedger((prev) => {
      const next: CycleLedgerEntry[] = prev.map((item) => {
        if (
          item.id !== entryId &&
          item.status === 'Pending' &&
          item.cycleEndDate < sub.cycleStartDate
        ) {
          return { ...item, status: 'Overdue' };
        }
        return item;
      });

      const idx = next.findIndex((x) => x.id === entryId);
      const updatedEntry: CycleLedgerEntry = {
        id: entryId,
        planId: sub.planId,
        planName: sub.planName,
        cycleScheduleLabel: sub.cycleScheduleLabel,
        cycleStartDate: sub.cycleStartDate,
        cycleEndDate: sub.cycleEndDate,
        amountInr: Number(sub.finalPayableInr || 0),
        baseAmountInr: Number(sub.baseAmountInr || 0),
        gstAmountInr: Number(sub.gstAmountInr || 0),
        penaltyAmountInr: Number(sub.penaltyAmountInr || 0),
        status: resolvedStatus,
        addedAt:
          idx >= 0
            ? next[idx].addedAt
            : sub.assignedDate || sub.cycleStartDate || today,
        paidAt: sub.paidAt,
        paymentMethod: sub.paymentMethod,
        transactionRef: sub.transactionRef,
      };

      if (idx >= 0) {
        next[idx] = updatedEntry;
      } else {
        next.unshift(updatedEntry);
      }

      next.sort((a, b) =>
        b.cycleStartDate.localeCompare(a.cycleStartDate)
      );

      void AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(
        () => undefined
      );
      return next;
    });
  }, [sub, storageKey]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await syncDriverFromAdmin();
    } finally {
      setRefreshing(false);
    }
  };

  const currentEntryId = sub
    ? `${sub.planId}:${sub.cycleStartDate}:${sub.cycleEndDate}`
    : null;

  // Older unpaid cycles (current cycle is shown on the main green card above)
  const overdueOrPastDueEntries = useMemo(
    () =>
      ledger.filter(
        (item) =>
          item.id !== currentEntryId &&
          (item.status === 'Overdue' || item.status === 'Pending')
      ),
    [ledger, currentEntryId]
  );

  // Completed payment history
  const paymentHistory = useMemo(
    () =>
      ledger
        .filter((item) => item.status === 'Paid')
        .sort((a, b) =>
          (b.paidAt || b.cycleEndDate).localeCompare(a.paidAt || a.cycleEndDate)
        ),
    [ledger]
  );

  const isCurrentCycleSettled = Boolean(
    sub && (sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived')
  );

  // Only roll the main green card to next week after Saturday night ends (today > cycleEndDate)
  const hasCycleEnded = Boolean(
    sub && sub.cycleEndDate && todayYmd() > sub.cycleEndDate
  );

  const nextCycleSub: DriverSubscriptionInfo | null = useMemo(
    () =>
      isCurrentCycleSettled && sub
        ? buildNextBillingCycle(sub, new Date(nowMs))
        : null,
    [isCurrentCycleSettled, sub, nowMs]
  );

  const rolledOverToNext = Boolean(
    isCurrentCycleSettled && hasCycleEnded && nextCycleSub
  );

  // Green card shows next week automatically after Saturday night ends;
  // while still in the paid week (through Saturday night), green card confirms PAID.
  const displaySub: DriverSubscriptionInfo | null = rolledOverToNext
    ? nextCycleSub
    : sub;

  const showAdvanceInBillingCycles = Boolean(
    isCurrentCycleSettled && !hasCycleEnded && nextCycleSub
  );

  const activeCycleStatus = useMemo(() => {
    if (!displaySub) return null;
    return displaySub.paymentStatus;
  }, [displaySub]);

  const isFutureAdvanceCycle = Boolean(
    displaySub &&
      displaySub.paymentStatus === 'Pending' &&
      todayYmd() < displaySub.cycleStartDate
  );

  const activeBadgeLabel = isFutureAdvanceCycle
    ? 'ADVANCE PAY'
    : activeCycleStatus
      ? activeCycleStatus.toUpperCase()
      : '';

  const canPayCurrentCycle =
    activeCycleStatus === 'Pending' || activeCycleStatus === 'Overdue';

  const rentBanner = useMemo(
    () => getRentBannerState(displaySub, new Date(nowMs)),
    [displaySub, nowMs]
  );

  const markPaymentCompleteLocally = useCallback(
    async (
      session: PendingRazorpaySession,
      paymentId?: string,
      updatedSub?: DriverSubscriptionInfo | null
    ) => {
      const target = session.targetEntry;
      const isCurrentCycle = !target || target.id === currentEntryId;

      if (updatedSub) {
        await updateSettings({
          syncedDriver: {
            ...(settings.syncedDriver || {}),
            subscription: updatedSub,
            lastSyncedAt: new Date().toISOString(),
          },
        });
      } else if (isCurrentCycle) {
        await syncDriverFromAdmin();
      }

      if (target) {
        const nowIso = new Date().toISOString();
        setLedger((prev) => {
          const next = prev.map((item) =>
            item.id === target.id
              ? {
                ...item,
                status: 'Paid' as const,
                paidAt: nowIso,
                paymentMethod: 'Razorpay',
                transactionRef: paymentId || session.paymentLinkId,
              }
              : item
          );
          void AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(
            () => undefined
          );
          return next;
        });
      }

      setRzpSession(null);
      setErrorMessage(null);
      setStatusMessage(
        paymentId
          ? `Payment verified via Razorpay (${paymentId}).`
          : 'Payment verified via Razorpay.'
      );
    },
    [
      currentEntryId,
      settings.syncedDriver,
      storageKey,
      syncDriverFromAdmin,
      updateSettings,
    ]
  );

  const verifyRazorpaySession = useCallback(
    async (session: PendingRazorpaySession, silent = false) => {
      if (verifyingRef.current) return;
      verifyingRef.current = true;
      if (!silent) setVerifyingPayment(true);
      try {
        const res = await checkSubscriptionRazorpayStatus({
          driverUuid: settings.syncedDriver?.driverUuid,
          driverId: settings.syncedDriver?.driverId,
          mobileNumber: settings.ownerPhone,
          paymentLinkId: session.paymentLinkId,
          targetSubscription: session.targetSubscription || null,
          baseUrl: settings.adminSyncUrl,
        });
        if (res.paid) {
          await markPaymentCompleteLocally(
            session,
            res.paymentId,
            res.subscription
          );
        } else if (!silent) {
          setErrorMessage(
            res.error ||
            `Razorpay status: ${res.status || 'pending'}. Complete payment in Razorpay and tap Verify.`
          );
        }
      } finally {
        verifyingRef.current = false;
        if (!silent) setVerifyingPayment(false);
      }
    },
    [
      markPaymentCompleteLocally,
      settings.adminSyncUrl,
      settings.ownerPhone,
      settings.syncedDriver?.driverId,
      settings.syncedDriver?.driverUuid,
    ]
  );

  // Auto-poll Razorpay status while in-app checkout is open + on foreground resume
  useEffect(() => {
    if (!rzpSession) return;
    const interval = setInterval(() => {
      void verifyRazorpaySession(rzpSession, true);
    }, 2500);
    const subApp = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void verifyRazorpaySession(rzpSession, true);
      }
    });
    return () => {
      clearInterval(interval);
      subApp.remove();
    };
  }, [rzpSession, verifyRazorpaySession]);

  const handleOpenExternalUpiUrl = useCallback((rawUrl: string) => {
    let targetUrl = rawUrl;
    if (/^intent:\/\//i.test(rawUrl)) {
      const schemeMatch = rawUrl.match(/;scheme=([^;]+)/i);
      const scheme = schemeMatch?.[1] || 'upi';
      targetUrl = rawUrl
        .replace(/^intent:\/\//i, `${scheme}://`)
        .replace(/#Intent;.*$/i, '');
    }
    void Linking.openURL(targetUrl).catch(() => {
      setErrorMessage('No compatible UPI app found on this device. Try UPI ID, Card, or Netbanking inside checkout.');
    });
  }, []);

  const handleStartRazorpayPayment = async (
    target?: CycleLedgerEntry,
    targetSubscription?: DriverSubscriptionInfo | null
  ) => {
    const activeTargetSub = targetSubscription || displaySub;
    if (!activeTargetSub && !target) return;
    const amountInr = Number(
      target?.amountInr ?? activeTargetSub?.finalPayableInr ?? 0
    );
    if (amountInr < 1) {
      setErrorMessage('Invalid payable amount.');
      return;
    }
    setCreatingLink(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await createSubscriptionRazorpayLink({
        driverUuid: settings.syncedDriver?.driverUuid,
        driverId: settings.syncedDriver?.driverId,
        mobileNumber: settings.ownerPhone,
        driverName: settings.ownerName || 'Slick Driver',
        planName: target?.planName || activeTargetSub?.planName || 'Subscription',
        amountInr,
        targetSubscription: targetSubscription || null,
        baseUrl: settings.adminSyncUrl,
      });

      if (!res.ok || !res.shortUrl || !res.paymentLinkId) {
        setErrorMessage(res.error || 'Could not initiate Razorpay checkout.');
        return;
      }

      const session: PendingRazorpaySession = {
        paymentLinkId: res.paymentLinkId,
        shortUrl: res.shortUrl,
        amountInr,
        targetEntry: target || null,
        targetSubscription: targetSubscription || null,
      };
      setRzpSession(session);
      if (Platform.OS === 'web') {
        void Linking.openURL(res.shortUrl).catch(() => undefined);
      }
    } finally {
      setCreatingLink(false);
    }
  };

  const getStatusBadgeStyle = (st: string) => {
    if (st === 'Paid') {
      return { bg: '#111827', text: '#C8F23A' };
    }
    if (st === 'Overdue') {
      return { bg: '#DC2626', text: '#FFFFFF' };
    }
    if (st === 'Waived') {
      return { bg: '#334155', text: '#FFFFFF' };
    }
    return { bg: '#111827', text: '#FFFFFF' };
  };

  // ============================================================================
  // SUBSCRIPTION DETAILS PAGE (Opened when user clicks "View Subscription Details")
  // ============================================================================
  if (detailsOpen) {
    const penaltyRuleLabel =
      sub && sub.penaltyValue && sub.penaltyValue > 0
        ? sub.penaltyType === 'percentage'
          ? `${sub.penaltyValue}% ${sub.penaltyFrequency === 'per_day' ? 'per day' : 'one-time'}`
          : `₹${sub.penaltyValue.toLocaleString('en-IN')} ${sub.penaltyFrequency === 'per_day' ? 'per day' : 'one-time'}`
        : 'None';

    return (
      <View style={styles.screen}>
        {/* Header Bar */}
        <View style={styles.detailsHeaderBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => setDetailsOpen(false)}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.detailsHeaderTitle}>Subscription Details</Text>
          <View style={styles.backBtnSpacer} />
        </View>

        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
            />
          }
        >
          {displaySub ? (
            <>
              {/* Plan & Subscription Overview */}
              <View style={styles.whiteCard}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderIcon}>
                    <Ionicons name="ribbon-outline" size={16} color={theme.textPrimary} />
                  </View>
                  <Text style={styles.cardHeaderTitle}>
                    {rolledOverToNext ? 'Next Cycle Plan & Subscription' : 'Plan & Subscription'}
                  </Text>
                </View>
                <View style={styles.bentoGrid}>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Subscription Plan</Text>
                    <Text style={styles.bentoValue}>{displaySub.planName}</Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Status</Text>
                    <Text
                      style={[
                        styles.bentoValue,
                        activeCycleStatus === 'Paid' && { color: '#16A34A' },
                        activeCycleStatus === 'Overdue' && { color: '#DC2626' },
                      ]}
                    >
                      {isFutureAdvanceCycle
                        ? 'Advance Pay'
                        : activeCycleStatus || displaySub.paymentStatus}
                    </Text>
                  </View>
                  <View style={styles.bentoTileFull}>
                    <Text style={styles.bentoLabel}>Billing Schedule</Text>
                    <Text style={styles.bentoValue}>
                      {displaySub.cycleScheduleLabel || displaySub.frequency.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Plan Started</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDate(displaySub.assignedDate || displaySub.cycleStartDate)}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Cycle Days</Text>
                    <Text style={styles.bentoValue}>
                      {displaySub.activeDays} / {displaySub.cycleTotalDays} days
                    </Text>
                  </View>
                </View>
              </View>

              {/* Cycle & Pay By Dates */}
              <View style={styles.whiteCard}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderIcon}>
                    <Ionicons name="calendar-outline" size={16} color={theme.textPrimary} />
                  </View>
                  <Text style={styles.cardHeaderTitle}>Cycle &amp; Payment Due</Text>
                </View>
                <View style={styles.bentoGrid}>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Cycle Started</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDate(displaySub.cycleStartDate)}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Pay By / End Date</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDate(displaySub.cycleEndDate)}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Grace Period & Late Penalty */}
              <View style={styles.whiteCard}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderIcon}>
                    <Ionicons name="time-outline" size={16} color={theme.textPrimary} />
                  </View>
                  <Text style={styles.cardHeaderTitle}>Grace Period &amp; Penalty</Text>
                </View>
                <View style={styles.bentoGrid}>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Grace Period</Text>
                    <Text style={styles.bentoValue}>
                      {displaySub.gracePeriodHours || 0} hours
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Penalty After Grace</Text>
                    <Text style={styles.bentoValue}>{penaltyRuleLabel}</Text>
                  </View>
                  <View style={styles.bentoTileFull}>
                    <Text style={styles.bentoLabel}>Grace Ends At</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDateTime(displaySub.graceEndsAt)}
                    </Text>
                  </View>
                  <View style={styles.bentoTileFull}>
                    <Text style={styles.bentoLabel}>Current Late Penalty Charged</Text>
                    <Text
                      style={[
                        styles.bentoValue,
                        displaySub.penaltyAmountInr > 0 && { color: '#DC2626' },
                      ]}
                    >
                      ₹{Number(displaySub.penaltyAmountInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Amount Breakdown */}
              <View style={styles.whiteCard}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderIcon}>
                    <Ionicons name="calculator-outline" size={16} color={theme.textPrimary} />
                  </View>
                  <Text style={styles.cardHeaderTitle}>Amount Breakdown</Text>
                </View>
                <View style={styles.bentoGrid}>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Base Plan Amount</Text>
                    <Text style={styles.bentoValue}>
                      ₹{Number(displaySub.baseAmountInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>
                      GST {displaySub.gstEnabled ? `(${displaySub.gstPercent}%)` : ''}
                    </Text>
                    <Text style={styles.bentoValue}>
                      {displaySub.gstEnabled
                        ? `₹${Number(displaySub.gstAmountInr || 0).toLocaleString('en-IN')}`
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Late Penalty</Text>
                    <Text style={styles.bentoValue}>
                      ₹{Number(displaySub.penaltyAmountInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Total Payable</Text>
                    <Text style={styles.bentoValue}>
                      ₹{Number(displaySub.finalPayableInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                </View>
              </View>

              {canPayCurrentCycle && displaySub ? (
                <TouchableOpacity
                  style={styles.detailsPayCta}
                  activeOpacity={0.85}
                  disabled={creatingLink}
                  onPress={() => {
                    if (rolledOverToNext && nextCycleSub) {
                      void handleStartRazorpayPayment(undefined, nextCycleSub);
                    } else {
                      const currentItem = ledger.find((x) => x.id === currentEntryId);
                      void handleStartRazorpayPayment(currentItem);
                    }
                  }}
                >
                  {creatingLink ? (
                    <ActivityIndicator size="small" color="#111827" />
                  ) : (
                    <Ionicons name="card" size={18} color="#111827" />
                  )}
                  <Text style={styles.detailsPayCtaText}>
                    {creatingLink
                      ? 'Opening Razorpay...'
                      : rolledOverToNext && nextCycleSub
                        ? `Pay ₹${Number(nextCycleSub.finalPayableInr || 0).toLocaleString('en-IN')} via Razorpay`
                        : `Pay ₹${Number(displaySub.finalPayableInr || 0).toLocaleString('en-IN')} via Razorpay`}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : (
            <View style={styles.whiteCard}>
              <Text style={styles.emptyMutedText}>
                No subscription plan is currently assigned to your driver profile.
              </Text>
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // MAIN WALLET VIEW
  // ============================================================================
  const cardBadge = activeCycleStatus
    ? getStatusBadgeStyle(activeCycleStatus)
    : { bg: '#111827', text: '#C8F23A' };

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
          />
        }
      >
        {statusMessage ? (
          <View style={styles.successBanner}>
            <Ionicons name="checkmark-circle" size={16} color="#15803D" />
            <Text style={styles.successBannerText}>{statusMessage}</Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={16} color="#DC2626" />
            <Text style={styles.errorBannerText}>{errorMessage}</Text>
          </View>
        ) : null}

        {rentBanner ? (
          <View
            style={[
              styles.satRentBanner,
              rentBanner.kind === 'overdue'
                ? {
                  backgroundColor: isDark ? '#2B1111' : '#FEE2E2',
                  borderColor: isDark ? '#DC2626' : '#EF4444',
                }
                : {
                  backgroundColor: isDark ? '#2B1F09' : '#FEF3C7',
                  borderColor: isDark ? '#B45309' : '#F59E0B',
                },
            ]}
          >
            <View
              style={[
                styles.satRentIconBox,
                rentBanner.kind === 'overdue'
                  ? { backgroundColor: isDark ? '#450A0A' : '#FECACA' }
                  : { backgroundColor: isDark ? '#451A03' : '#FDE68A' },
              ]}
            >
              <Ionicons
                name={
                  rentBanner.kind === 'overdue'
                    ? 'alert-circle-outline'
                    : 'warning-outline'
                }
                size={18}
                color={
                  rentBanner.kind === 'overdue'
                    ? isDark
                      ? '#FCA5A5'
                      : '#DC2626'
                    : isDark
                      ? '#FBBF24'
                      : '#B45309'
                }
              />
            </View>
            <View style={styles.satRentCopy}>
              <Text
                style={[
                  styles.satRentTitle,
                  {
                    color:
                      rentBanner.kind === 'overdue'
                        ? isDark
                          ? '#FECACA'
                          : '#991B1B'
                        : isDark
                          ? '#FDE68A'
                          : '#92400E',
                  },
                ]}
              >
                {rentBanner.title}
              </Text>
              <Text
                style={[
                  styles.satRentSub,
                  {
                    color:
                      rentBanner.kind === 'overdue'
                        ? isDark
                          ? '#FCA5A5'
                          : '#B91C1C'
                        : isDark
                          ? '#FCD34D'
                          : '#B45309',
                  },
                ]}
              >
                {rentBanner.subtitle}
              </Text>
            </View>
          </View>
        ) : null}

        {/* 1. GREEN DEBIT/CREDIT CARD STYLE PLAN CARD */}
        <View style={styles.greenCard}>
          {/* Decorative card circles */}
          <View style={styles.cardDecorCircleLg} pointerEvents="none" />
          <View style={styles.cardDecorCircleSm} pointerEvents="none" />

          {/* Card Top Row */}
          <View style={styles.greenCardTop}>
            <View style={styles.cardBrandRow}>
              <View style={styles.cardIconWrap}>
                <Image
                  source={SLICK_CARD_ICON}
                  style={styles.cardIconImg}
                  resizeMode="cover"
                />
              </View>
              <Text style={styles.cardBrandText}>SLICK PLAN</Text>
            </View>

            {displaySub && activeCycleStatus ? (
              <View
                style={[styles.cardStatusPill, { backgroundColor: cardBadge.bg }]}
              >
                <Text
                  style={[styles.cardStatusText, { color: cardBadge.text }]}
                >
                  {activeBadgeLabel}
                </Text>
              </View>
            ) : null}
          </View>

          {displaySub ? (
            <>
              {/* Direct Plan Amount + "Your Plan" */}
              <View style={styles.cardAmountSection}>
                <Text style={styles.cardAmountValue}>
                  ₹{Number(displaySub.finalPayableInr || 0).toLocaleString('en-IN')}
                </Text>
                <Text style={styles.cardPlanLabel}>
                  {rolledOverToNext
                    ? 'Next Cycle'
                    : isCurrentCycleSettled && !hasCycleEnded
                      ? 'This week payment done'
                      : 'Your Plan'}{' '}
                  • {displaySub.planName}
                  {rolledOverToNext ? ` (${displaySub.cycleTotalDays} days)` : ''}
                  {displaySub.penaltyAmountInr > 0
                    ? ` (incl. ₹${Number(displaySub.penaltyAmountInr).toLocaleString('en-IN')} penalty${displaySub.penaltyFrequency === 'per_day'
                      ? (() => {
                        const d = getOverdueDaysCount(displaySub, new Date(nowMs));
                        return d > 0 ? ` • ${d} ${d === 1 ? 'day' : 'days'}` : '';
                      })()
                      : ''
                    })`
                    : ''}
                </Text>
              </View>

              {/* Card Bottom: Start Date, Pay By Date & Pay Action */}
              <View style={styles.greenCardFooter}>
                <View style={styles.cardDatesRow}>
                  <View style={styles.cardDateBlock}>
                    <Text style={styles.cardDateCaption}>STARTED</Text>
                    <Text style={styles.cardDateText}>
                      {formatReadableDate(displaySub.cycleStartDate)}
                    </Text>
                  </View>
                  <View style={styles.cardDateBlock}>
                    <Text style={styles.cardDateCaption}>PAY BY</Text>
                    <Text style={styles.cardDateText}>
                      {formatReadableDate(displaySub.cycleEndDate)}
                    </Text>
                  </View>
                </View>

                {canPayCurrentCycle ? (
                  <TouchableOpacity
                    style={styles.cardPayBtn}
                    activeOpacity={0.85}
                    disabled={creatingLink}
                    onPress={() => {
                      if (rolledOverToNext && nextCycleSub) {
                        void handleStartRazorpayPayment(undefined, nextCycleSub);
                      } else {
                        const currentItem = ledger.find(
                          (x) => x.id === currentEntryId
                        );
                        void handleStartRazorpayPayment(currentItem);
                      }
                    }}
                  >
                    {creatingLink ? (
                      <ActivityIndicator size="small" color="#C8F23A" />
                    ) : (
                      <Ionicons name="card-outline" size={16} color="#C8F23A" />
                    )}
                    <Text style={styles.cardPayBtnText}>
                      {creatingLink
                        ? 'Opening...'
                        : isFutureAdvanceCycle
                          ? 'Pay Advance'
                          : 'Pay Now'}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.cardPaidPill}>
                    <Ionicons
                      name="checkmark-circle"
                      size={15}
                      color="#111827"
                    />
                    <Text style={styles.cardPaidPillText}>
                      {activeCycleStatus === 'Waived' ? 'Waived' : 'Paid'}
                    </Text>
                  </View>
                )}
              </View>
            </>
          ) : (
            <View style={styles.cardAmountSection}>
              <Text style={styles.cardAmountValue}>₹0</Text>
              <Text style={styles.cardPlanLabel}>
                Your Plan • Not Assigned Yet
              </Text>
              <TouchableOpacity
                style={[styles.cardPayBtn, { alignSelf: 'flex-start', marginTop: 14 }]}
                onPress={() => void handleRefresh()}
                activeOpacity={0.85}
              >
                <Ionicons name="refresh" size={15} color="#C8F23A" />
                <Text style={styles.cardPayBtnText}>
                  {refreshing ? 'Syncing...' : 'Sync Plan'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Overdue Past-Due Alert (if an older cycle is unpaid) */}
        {overdueOrPastDueEntries.length > 0 ? (
          <View style={styles.dueAlertCard}>
            <View style={styles.dueAlertTop}>
              <View style={styles.dueIconWrap}>
                <Ionicons name="alert-circle" size={20} color="#DC2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.dueAlertTitle}>Pending Cycle Due</Text>
                <Text style={styles.dueAlertSub}>
                  {formatReadableDate(overdueOrPastDueEntries[0].cycleStartDate)} –{' '}
                  {formatReadableDate(overdueOrPastDueEntries[0].cycleEndDate)} • ₹
                  {overdueOrPastDueEntries[0].amountInr.toLocaleString('en-IN')}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.payDueBtn}
              activeOpacity={0.85}
              disabled={creatingLink}
              onPress={() =>
                void handleStartRazorpayPayment(overdueOrPastDueEntries[0])
              }
            >
              <Ionicons name="card-outline" size={16} color="#FFFFFF" />
              <Text style={styles.payDueBtnText}>
                Pay Due ₹
                {overdueOrPastDueEntries[0].amountInr.toLocaleString('en-IN')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 2. VIEW SUBSCRIPTION DETAILS CARD */}
        <TouchableOpacity
          style={styles.detailsNavCard}
          activeOpacity={0.85}
          onPress={() => setDetailsOpen(true)}
        >
          <View style={styles.detailsNavIcon}>
            <Ionicons
              name="document-text-outline"
              size={19}
              color={theme.textPrimary}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.detailsNavTitle}>View Subscription Details</Text>
            <Text style={styles.detailsNavSub}>
              Plan start, cycle dates, grace period &amp; penalty
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={18}
            color={theme.textSecondary}
          />
        </TouchableOpacity>

        {/* 3. BILLING CYCLES (replaces Payment History) */}
        <View style={styles.historySection}>
          <Text style={styles.sectionHeading}>Billing Cycles</Text>

          {!displaySub && paymentHistory.length === 0 ? (
            <View style={styles.whiteCard}>
              <Text style={styles.emptyMutedText}>
                No billing cycles yet.
              </Text>
            </View>
          ) : (
            <View style={styles.whiteCard}>
              <View style={{ gap: 10 }}>
                {paymentHistory
                  .slice()
                  .reverse()
                  .map((item, idx) => (
                    <React.Fragment key={item.id}>
                      {idx > 0 ? <View style={styles.cycleStepDivider} /> : null}
                      <View style={styles.cycleStepRow}>
                        <View
                          style={[
                            styles.cycleStepDot,
                            { backgroundColor: '#DCFCE7' },
                          ]}
                        >
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color="#16A34A"
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cycleStepTitle}>
                            Week {idx + 1} • Completed
                          </Text>
                          <Text style={styles.cycleStepSub}>
                            {formatReadableDate(item.cycleStartDate)} –{' '}
                            {formatReadableDate(item.cycleEndDate)}
                          </Text>
                          <Text style={styles.cycleStepSub}>
                            Paid via {item.paymentMethod || 'Razorpay'}
                            {item.transactionRef
                              ? ` • ${item.transactionRef}`
                              : ''}
                          </Text>
                        </View>
                        <View style={styles.cycleStepRight}>
                          <Text style={styles.cycleStepAmount}>
                            ₹{item.amountInr.toLocaleString('en-IN')}
                          </Text>
                          <Text
                            style={[
                              styles.cycleStepBadge,
                              { color: '#16A34A' },
                            ]}
                          >
                            PAID
                          </Text>
                          <Text style={styles.historyDate}>
                            {formatReadableDate(
                              (item.paidAt || item.cycleEndDate).slice(0, 10)
                            )}
                          </Text>
                        </View>
                      </View>
                    </React.Fragment>
                  ))}

                {displaySub && canPayCurrentCycle ? (
                  <>
                    {paymentHistory.length > 0 ? (
                      <View style={styles.cycleStepDivider} />
                    ) : null}
                    <View style={styles.cycleStepRow}>
                      <View
                        style={[
                          styles.cycleStepDot,
                          {
                            backgroundColor:
                              displaySub.paymentStatus === 'Overdue'
                                ? '#FEE2E2'
                                : '#ECFCCB',
                          },
                        ]}
                      >
                        <Ionicons
                          name={
                            displaySub.paymentStatus === 'Overdue'
                              ? 'alert-circle'
                              : 'calendar-outline'
                          }
                          size={17}
                          color={
                            displaySub.paymentStatus === 'Overdue'
                              ? '#DC2626'
                              : '#3F6212'
                          }
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cycleStepTitle}>
                          Week {paymentHistory.length + 1} •{' '}
                          {isFutureAdvanceCycle
                            ? 'Next Cycle (Advance Pay)'
                            : displaySub.paymentStatus === 'Overdue'
                              ? 'Overdue'
                              : 'Current Cycle'}
                        </Text>
                        <Text style={styles.cycleStepSub}>
                          {formatReadableDate(displaySub.cycleStartDate)} –{' '}
                          {formatReadableDate(displaySub.cycleEndDate)} (
                          {displaySub.activeDays}{' '}
                          {displaySub.activeDays === 1 ? 'day' : 'days'})
                        </Text>
                      </View>
                      <View style={styles.cycleStepRight}>
                        <Text style={styles.cycleStepAmount}>
                          ₹
                          {Number(displaySub.finalPayableInr || 0).toLocaleString(
                            'en-IN'
                          )}
                        </Text>
                        <Text
                          style={[
                            styles.cycleStepBadge,
                            {
                              color:
                                displaySub.paymentStatus === 'Overdue'
                                  ? '#DC2626'
                                  : '#3F6212',
                            },
                          ]}
                        >
                          {isFutureAdvanceCycle
                            ? 'ADVANCE'
                            : displaySub.paymentStatus.toUpperCase()}
                        </Text>
                      </View>
                    </View>
                  </>
                ) : null}

                {showAdvanceInBillingCycles && nextCycleSub ? (
                  <>
                    {paymentHistory.length > 0 ? (
                      <View style={styles.cycleStepDivider} />
                    ) : null}
                    <View style={styles.cycleStepRow}>
                      <View
                        style={[
                          styles.cycleStepDot,
                          { backgroundColor: '#ECFCCB' },
                        ]}
                      >
                        <Ionicons
                          name="calendar-outline"
                          size={17}
                          color="#3F6212"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cycleStepTitle}>
                          Week {paymentHistory.length + 1} • Next Week (Advance Pay)
                        </Text>
                        <Text style={styles.cycleStepSub}>
                          {formatReadableDate(nextCycleSub.cycleStartDate)} –{' '}
                          {formatReadableDate(nextCycleSub.cycleEndDate)} (
                          {nextCycleSub.cycleTotalDays}{' '}
                          {nextCycleSub.cycleTotalDays === 1 ? 'day' : 'days'})
                        </Text>
                      </View>
                      <View style={styles.cycleStepRight}>
                        <Text style={styles.cycleStepAmount}>
                          ₹
                          {Number(nextCycleSub.finalPayableInr || 0).toLocaleString(
                            'en-IN'
                          )}
                        </Text>
                        <TouchableOpacity
                          style={styles.advancePayMiniBtn}
                          activeOpacity={0.85}
                          disabled={creatingLink}
                          onPress={() =>
                            void handleStartRazorpayPayment(undefined, nextCycleSub)
                          }
                        >
                          <Text style={styles.advancePayMiniBtnText}>
                            {creatingLink ? 'Opening...' : 'Pay Advance'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </>
                ) : null}
              </View>
            </View>
          )}
        </View>
      </ScrollView>

      {/* In-App Razorpay Checkout Modal (WebView on Native, Verification Card on Web) */}
      <Modal
        visible={Boolean(rzpSession)}
        transparent={Platform.OS === 'web'}
        animationType={Platform.OS === 'web' ? 'fade' : 'slide'}
        onRequestClose={() => setRzpSession(null)}
      >
        {Platform.OS === 'web' ? (
          <View style={styles.modalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setRzpSession(null)}
            />
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Razorpay Payment</Text>
                <TouchableOpacity onPress={() => setRzpSession(null)}>
                  <Ionicons name="close" size={20} color={theme.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.rzpAmountBox}>
                <Text style={styles.rzpAmountLabel}>PAYABLE AMOUNT</Text>
                <Text style={styles.rzpAmountValue}>
                  ₹{Number(rzpSession?.amountInr || 0).toLocaleString('en-IN')}
                </Text>
                <Text style={styles.rzpAmountSub}>
                  Complete payment in the opened Razorpay checkout page. Status updates automatically once paid.
                </Text>
              </View>

              <TouchableOpacity
                style={styles.rzpVerifyBtn}
                disabled={verifyingPayment}
                onPress={() =>
                  rzpSession && void verifyRazorpaySession(rzpSession, false)
                }
              >
                {verifyingPayment ? (
                  <ActivityIndicator size="small" color="#111827" />
                ) : (
                  <Ionicons name="checkmark-circle" size={18} color="#111827" />
                )}
                <Text style={styles.rzpVerifyText}>
                  {verifyingPayment ? 'Checking Razorpay...' : 'Verify Payment Status'}
                </Text>
              </TouchableOpacity>

              {rzpSession?.shortUrl ? (
                <TouchableOpacity
                  style={styles.rzpReopenBtn}
                  onPress={() =>
                    void Linking.openURL(rzpSession.shortUrl).catch(() => undefined)
                  }
                >
                  <Ionicons name="open-outline" size={16} color={theme.textPrimary} />
                  <Text style={styles.rzpReopenText}>Open Razorpay Checkout Again</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : (
          <SafeAreaView style={styles.rzpWebModalSafe} edges={['top', 'bottom']}>
            <View style={styles.rzpWebHeader}>
              <TouchableOpacity
                style={styles.rzpWebCloseBtn}
                onPress={() => {
                  const cur = rzpSession;
                  setRzpSession(null);
                  if (cur) {
                    void verifyRazorpaySession(cur, true);
                  }
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="arrow-back" size={18} color={theme.textPrimary} />
                <Text style={styles.rzpWebCloseText}>Back</Text>
              </TouchableOpacity>

              <View style={styles.rzpWebTitleWrap}>
                <Text style={styles.rzpWebTitle} numberOfLines={1}>
                  Razorpay Secure Pay
                </Text>
                <Text style={styles.rzpWebSub}>
                  ₹{Number(rzpSession?.amountInr || 0).toLocaleString('en-IN')} • Auto-verifying
                </Text>
              </View>

              <TouchableOpacity
                style={styles.rzpWebVerifyPill}
                disabled={verifyingPayment}
                onPress={() =>
                  rzpSession && void verifyRazorpaySession(rzpSession, false)
                }
                activeOpacity={0.85}
              >
                {verifyingPayment ? (
                  <ActivityIndicator size="small" color="#111827" />
                ) : (
                  <Ionicons name="checkmark-circle" size={14} color="#111827" />
                )}
                <Text style={styles.rzpWebVerifyPillText}>
                  {verifyingPayment ? 'Checking' : 'Verify'}
                </Text>
              </TouchableOpacity>
            </View>

            {rzpSession?.shortUrl ? (
              <WebView
                source={{ uri: rzpSession.shortUrl }}
                style={styles.rzpWebView}
                javaScriptEnabled
                domStorageEnabled
                thirdPartyCookiesEnabled
                sharedCookiesEnabled
                setSupportMultipleWindows={false}
                startInLoadingState
                renderLoading={() => (
                  <View style={styles.rzpWebLoading}>
                    <ActivityIndicator size="large" color="#65A30D" />
                    <Text style={styles.rzpWebLoadingText}>
                      Opening Razorpay Checkout...
                    </Text>
                  </View>
                )}
                onShouldStartLoadWithRequest={(req) => {
                  const url = req.url || '';
                  if (
                    /^https?:\/\//i.test(url) ||
                    /^about:/i.test(url) ||
                    /^blob:/i.test(url) ||
                    /^data:/i.test(url)
                  ) {
                    return true;
                  }
                  handleOpenExternalUpiUrl(url);
                  return false;
                }}
                onNavigationStateChange={(nav) => {
                  const url = nav.url || '';
                  if (
                    rzpSession &&
                    (url.includes('razorpay_payment_id') ||
                      url.includes('razorpay_payment_link_status=paid'))
                  ) {
                    void verifyRazorpaySession(rzpSession, true);
                  }
                }}
              />
            ) : null}
          </SafeAreaView>
        )}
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
      gap: 14,
      paddingBottom: 32,
    },
    successBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: '#DCFCE7',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    successBannerText: {
      color: '#15803D',
      fontSize: 12.5,
      fontWeight: '700',
      flex: 1,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: isDark ? '#3B1219' : '#FEE2E2',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    errorBannerText: {
      color: isDark ? '#FCA5A5' : '#DC2626',
      fontSize: 12.5,
      fontWeight: '700',
      flex: 1,
    },
    // Green Debit/Credit Card Style Plan Card
    greenCard: {
      backgroundColor: '#C8F23A',
      borderRadius: 24,
      padding: 20,
      overflow: 'hidden',
      position: 'relative',
      minHeight: 196,
      justifyContent: 'space-between',
      gap: 18,
    },
    cardDecorCircleLg: {
      position: 'absolute',
      right: -36,
      top: -36,
      width: 150,
      height: 150,
      borderRadius: 75,
      backgroundColor: 'rgba(17, 24, 39, 0.06)',
    },
    cardDecorCircleSm: {
      position: 'absolute',
      right: 36,
      bottom: -48,
      width: 110,
      height: 110,
      borderRadius: 55,
      backgroundColor: 'rgba(255, 255, 255, 0.25)',
    },
    greenCardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    cardBrandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    cardIconWrap: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: '#111827',
      overflow: 'hidden',
      backgroundColor: '#C8F23A',
    },
    cardIconImg: {
      width: '100%',
      height: '100%',
    },
    cardBrandText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 1.1,
    },
    cardStatusPill: {
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    cardStatusText: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 0.6,
    },
    cardAmountSection: {
      gap: 2,
    },
    cardAmountValue: {
      color: '#111827',
      fontSize: 38,
      fontWeight: '800',
      letterSpacing: -1,
    },
    cardPlanLabel: {
      color: 'rgba(17, 24, 39, 0.78)',
      fontSize: 14,
      fontWeight: '700',
    },
    greenCardFooter: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 12,
    },
    cardDatesRow: {
      flexDirection: 'row',
      gap: 18,
      flex: 1,
    },
    cardDateBlock: {
      gap: 2,
    },
    cardDateCaption: {
      color: 'rgba(17, 24, 39, 0.6)',
      fontSize: 9.5,
      fontWeight: '800',
      letterSpacing: 0.7,
    },
    cardDateText: {
      color: '#111827',
      fontSize: 12.5,
      fontWeight: '800',
    },
    cardPayBtn: {
      backgroundColor: '#111827',
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    cardPayBtnText: {
      color: '#C8F23A',
      fontSize: 13,
      fontWeight: '800',
    },
    cardPaidPill: {
      backgroundColor: 'rgba(255, 255, 255, 0.55)',
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    cardPaidPillText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    // Overdue Alert
    dueAlertCard: {
      backgroundColor: isDark ? '#2A1215' : '#FEF2F2',
      borderRadius: 18,
      padding: 14,
      gap: 12,
    },
    dueAlertTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    dueIconWrap: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: isDark ? '#451A1E' : '#FEE2E2',
      alignItems: 'center',
      justifyContent: 'center',
    },
    dueAlertTitle: {
      color: isDark ? '#FCA5A5' : '#991B1B',
      fontSize: 14,
      fontWeight: '800',
    },
    dueAlertSub: {
      color: isDark ? '#FECACA' : '#B91C1C',
      fontSize: 12,
      marginTop: 2,
    },
    payDueBtn: {
      backgroundColor: '#DC2626',
      borderRadius: 12,
      paddingVertical: 11,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    payDueBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    // View Subscription Details Card
    detailsNavCard: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 15,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    detailsNavIcon: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    detailsNavTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    detailsNavSub: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    // Payment History
    historySection: {
      gap: 10,
      marginTop: 2,
    },
    sectionHeading: {
      color: theme.textPrimary,
      fontSize: 15.5,
      fontWeight: '800',
      paddingHorizontal: 2,
    },
    historyCard: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    historyIconWrap: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: isDark ? '#14331D' : '#DCFCE7',
      alignItems: 'center',
      justifyContent: 'center',
    },
    historyTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '800',
    },
    historyMeta: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    historySubMeta: {
      color: theme.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    historyRight: {
      alignItems: 'flex-end',
    },
    historyAmount: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    historyDate: {
      color: theme.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    whiteCard: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 16,
      gap: 12,
    },
    emptyMutedText: {
      color: theme.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    // Details Page
    detailsHeaderBar: {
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
    detailsHeaderTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    cardHeaderIcon: {
      width: 28,
      height: 28,
      borderRadius: 9,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardHeaderTitle: {
      color: theme.textPrimary,
      fontSize: 14.5,
      fontWeight: '800',
    },
    bentoGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    bentoTile: {
      flexGrow: 1,
      flexBasis: '46%',
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 11,
      gap: 4,
    },
    bentoTileFull: {
      flexBasis: '100%',
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 11,
      gap: 4,
    },
    bentoLabel: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    bentoValue: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '800',
    },
    detailsPayCta: {
      backgroundColor: '#C8F23A',
      borderRadius: 16,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    detailsPayCtaText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    // Razorpay Modal
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'center',
      padding: 18,
    },
    modalCard: {
      backgroundColor: cardBg,
      borderRadius: 22,
      padding: 18,
      gap: 14,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    modalTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    rzpAmountBox: {
      backgroundColor: tileBg,
      borderRadius: 16,
      padding: 16,
      alignItems: 'center',
      gap: 4,
    },
    rzpAmountLabel: {
      color: theme.textMuted,
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 0.7,
    },
    rzpAmountValue: {
      color: theme.textPrimary,
      fontSize: 30,
      fontWeight: '800',
    },
    rzpAmountSub: {
      color: theme.textSecondary,
      fontSize: 12,
      textAlign: 'center',
      lineHeight: 17,
      marginTop: 4,
    },
    rzpVerifyBtn: {
      backgroundColor: '#C8F23A',
      borderRadius: 14,
      paddingVertical: 13,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    rzpVerifyText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    rzpReopenBtn: {
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingVertical: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    rzpReopenText: {
      color: theme.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    rzpWebModalSafe: {
      flex: 1,
      backgroundColor: cardBg,
    },
    rzpWebHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
      backgroundColor: cardBg,
      gap: 10,
    },
    rzpWebCloseBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: tileBg,
    },
    rzpWebCloseText: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '700',
    },
    rzpWebTitleWrap: {
      flex: 1,
      alignItems: 'center',
    },
    rzpWebTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '800',
    },
    rzpWebSub: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '600',
      marginTop: 1,
    },
    rzpWebVerifyPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: '#C8F23A',
    },
    rzpWebVerifyPillText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    rzpWebView: {
      flex: 1,
      backgroundColor: '#FFFFFF',
    },
    rzpWebLoading: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#FFFFFF',
      gap: 10,
    },
    rzpWebLoadingText: {
      color: '#334155',
      fontSize: 13,
      fontWeight: '600',
    },
    satRentBanner: {
      borderRadius: 16,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    satRentIconBox: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    satRentCopy: {
      flex: 1,
      gap: 2,
    },
    satRentTitle: {
      fontSize: 13,
      fontWeight: '800',
    },
    satRentSub: {
      fontSize: 11.5,
      fontWeight: '600',
    },
    cycleStepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    cycleStepDot: {
      width: 34,
      height: 34,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cycleStepTitle: {
      color: theme.textPrimary,
      fontSize: 13.5,
      fontWeight: '800',
    },
    cycleStepSub: {
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '600',
      marginTop: 2,
    },
    cycleStepRight: {
      alignItems: 'flex-end',
      gap: 2,
    },
    cycleStepAmount: {
      color: theme.textPrimary,
      fontSize: 13.5,
      fontWeight: '800',
    },
    cycleStepBadge: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
    cycleStepDivider: {
      height: 1,
      backgroundColor: theme.border,
      marginLeft: 46,
    },
    advancePayMiniBtn: {
      marginTop: 4,
      backgroundColor: '#111827',
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    advancePayMiniBtnText: {
      color: '#C8F23A',
      fontSize: 10.5,
      fontWeight: '800',
    },
  });
};
