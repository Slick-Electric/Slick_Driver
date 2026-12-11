import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const SLICK_CARD_ICON = require('../../assets/slick-card-icon.png');
import { DriverSubscriptionInfo } from '../protocol/types';
import {
  checkSubscriptionRazorpayStatus,
  createSubscriptionRazorpayLink,
} from '../services/driverSyncService';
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

  const sub: DriverSubscriptionInfo | null =
    settings.syncedDriver?.subscription || null;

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
    const isPastEnd = Boolean(sub.cycleEndDate && today > sub.cycleEndDate);
    const resolvedStatus: CycleLedgerEntry['status'] =
      sub.paymentStatus === 'Pending' && isPastEnd
        ? 'Overdue'
        : sub.paymentStatus;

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

  // Past/overdue unpaid cycles
  const overdueOrPastDueEntries = useMemo(
    () =>
      ledger.filter(
        (item) =>
          item.status === 'Overdue' ||
          (item.id !== currentEntryId && item.status === 'Pending')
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

  const activeCycleStatus = useMemo(() => {
    if (!sub) return null;
    const today = todayYmd();
    if (
      sub.paymentStatus === 'Pending' &&
      sub.cycleEndDate &&
      today > sub.cycleEndDate
    ) {
      return 'Overdue' as const;
    }
    return sub.paymentStatus;
  }, [sub]);

  const canPayCurrentCycle =
    activeCycleStatus === 'Pending' || activeCycleStatus === 'Overdue';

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

  // Auto-poll Razorpay status while checkout modal is open + on foreground resume
  useEffect(() => {
    if (!rzpSession) return;
    const interval = setInterval(() => {
      void verifyRazorpaySession(rzpSession, true);
    }, 3500);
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

  const handleStartRazorpayPayment = async (target?: CycleLedgerEntry) => {
    if (!sub && !target) return;
    const amountInr = Number(target?.amountInr ?? sub?.finalPayableInr ?? 0);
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
        planName: target?.planName || sub?.planName || 'Subscription',
        amountInr,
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
      };
      setRzpSession(session);
      void Linking.openURL(res.shortUrl).catch(() => undefined);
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
          {sub ? (
            <>
              {/* Plan & Subscription Overview */}
              <View style={styles.whiteCard}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardHeaderIcon}>
                    <Ionicons name="ribbon-outline" size={16} color={theme.textPrimary} />
                  </View>
                  <Text style={styles.cardHeaderTitle}>Plan &amp; Subscription</Text>
                </View>
                <View style={styles.bentoGrid}>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Subscription Plan</Text>
                    <Text style={styles.bentoValue}>{sub.planName}</Text>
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
                      {activeCycleStatus || sub.paymentStatus}
                    </Text>
                  </View>
                  <View style={styles.bentoTileFull}>
                    <Text style={styles.bentoLabel}>Billing Schedule</Text>
                    <Text style={styles.bentoValue}>
                      {sub.cycleScheduleLabel || sub.frequency.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Plan Started</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDate(sub.assignedDate || sub.cycleStartDate)}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Cycle Days</Text>
                    <Text style={styles.bentoValue}>
                      {sub.activeDays} / {sub.cycleTotalDays} days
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
                      {formatReadableDate(sub.cycleStartDate)}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Pay By / End Date</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDate(sub.cycleEndDate)}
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
                      {sub.gracePeriodHours || 0} hours
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Penalty After Grace</Text>
                    <Text style={styles.bentoValue}>{penaltyRuleLabel}</Text>
                  </View>
                  <View style={styles.bentoTileFull}>
                    <Text style={styles.bentoLabel}>Grace Ends At</Text>
                    <Text style={styles.bentoValue}>
                      {formatReadableDateTime(sub.graceEndsAt)}
                    </Text>
                  </View>
                  <View style={styles.bentoTileFull}>
                    <Text style={styles.bentoLabel}>Current Late Penalty Charged</Text>
                    <Text
                      style={[
                        styles.bentoValue,
                        sub.penaltyAmountInr > 0 && { color: '#DC2626' },
                      ]}
                    >
                      ₹{Number(sub.penaltyAmountInr || 0).toLocaleString('en-IN')}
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
                      ₹{Number(sub.baseAmountInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>
                      GST {sub.gstEnabled ? `(${sub.gstPercent}%)` : ''}
                    </Text>
                    <Text style={styles.bentoValue}>
                      {sub.gstEnabled
                        ? `₹${Number(sub.gstAmountInr || 0).toLocaleString('en-IN')}`
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Late Penalty</Text>
                    <Text style={styles.bentoValue}>
                      ₹{Number(sub.penaltyAmountInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.bentoTile}>
                    <Text style={styles.bentoLabel}>Total Payable</Text>
                    <Text style={styles.bentoValue}>
                      ₹{Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                </View>
              </View>

              {canPayCurrentCycle ? (
                <TouchableOpacity
                  style={styles.detailsPayCta}
                  activeOpacity={0.85}
                  disabled={creatingLink}
                  onPress={() => {
                    const currentItem = ledger.find((x) => x.id === currentEntryId);
                    void handleStartRazorpayPayment(currentItem);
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
                      : `Pay ₹${Number(sub.finalPayableInr || 0).toLocaleString('en-IN')} via Razorpay`}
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

            {sub && activeCycleStatus ? (
              <View
                style={[styles.cardStatusPill, { backgroundColor: cardBadge.bg }]}
              >
                <Text
                  style={[styles.cardStatusText, { color: cardBadge.text }]}
                >
                  {activeCycleStatus.toUpperCase()}
                </Text>
              </View>
            ) : null}
          </View>

          {sub ? (
            <>
              {/* Direct Plan Amount + "Your Plan" */}
              <View style={styles.cardAmountSection}>
                <Text style={styles.cardAmountValue}>
                  ₹{Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}
                </Text>
                <Text style={styles.cardPlanLabel}>
                  Your Plan • {sub.planName}
                </Text>
              </View>

              {/* Card Bottom: Start Date, Pay By Date & Pay Action */}
              <View style={styles.greenCardFooter}>
                <View style={styles.cardDatesRow}>
                  <View style={styles.cardDateBlock}>
                    <Text style={styles.cardDateCaption}>STARTED</Text>
                    <Text style={styles.cardDateText}>
                      {formatReadableDate(sub.cycleStartDate)}
                    </Text>
                  </View>
                  <View style={styles.cardDateBlock}>
                    <Text style={styles.cardDateCaption}>PAY BY</Text>
                    <Text style={styles.cardDateText}>
                      {formatReadableDate(sub.cycleEndDate)}
                    </Text>
                  </View>
                </View>

                {canPayCurrentCycle ? (
                  <TouchableOpacity
                    style={styles.cardPayBtn}
                    activeOpacity={0.85}
                    disabled={creatingLink}
                    onPress={() => {
                      const currentItem = ledger.find(
                        (x) => x.id === currentEntryId
                      );
                      void handleStartRazorpayPayment(currentItem);
                    }}
                  >
                    {creatingLink ? (
                      <ActivityIndicator size="small" color="#C8F23A" />
                    ) : (
                      <Ionicons name="card-outline" size={16} color="#C8F23A" />
                    )}
                    <Text style={styles.cardPayBtnText}>
                      {creatingLink ? 'Opening...' : 'Pay Now'}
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

        {/* 3. PAYMENT HISTORY */}
        <View style={styles.historySection}>
          <Text style={styles.sectionHeading}>Payment History</Text>

          {paymentHistory.length === 0 ? (
            <View style={styles.whiteCard}>
              <Text style={styles.emptyMutedText}>
                No completed payments yet.
              </Text>
            </View>
          ) : (
            paymentHistory.map((item) => (
              <View key={item.id} style={styles.historyCard}>
                <View style={styles.historyIconWrap}>
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color="#16A34A"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.historyTitle}>
                    {item.planName} Plan
                  </Text>
                  <Text style={styles.historyMeta}>
                    {formatReadableDate(item.cycleStartDate)} –{' '}
                    {formatReadableDate(item.cycleEndDate)}
                  </Text>
                  <Text style={styles.historySubMeta}>
                    Paid via {item.paymentMethod || 'Razorpay'}
                    {item.transactionRef ? ` • ${item.transactionRef}` : ''}
                  </Text>
                </View>
                <View style={styles.historyRight}>
                  <Text style={styles.historyAmount}>
                    ₹{item.amountInr.toLocaleString('en-IN')}
                  </Text>
                  <Text style={styles.historyDate}>
                    {formatReadableDate(
                      (item.paidAt || item.cycleEndDate).slice(0, 10)
                    )}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Razorpay Payment Verification Modal */}
      <Modal
        visible={Boolean(rzpSession)}
        transparent
        animationType="fade"
        onRequestClose={() => setRzpSession(null)}
      >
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
  });
};
