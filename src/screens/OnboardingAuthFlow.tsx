import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  sendDriverAppOtp,
  verifyDriverAppOtp,
} from '../services/driverSyncService';
import { useBms } from '../store/BmsContext';
import { COLORS } from '../theme/colors';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const SLICK_LOGO_IMAGE = require('../../assets/slick-brand-logo.png');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SCOOTER_COCKPIT_IMAGE = require('../../assets/scooter-cockpit-welcome.png');

const CTA_GREEN = '#B8EC28';
const COUNTRY_CODES = ['+91', '+1', '+44', '+971'] as const;

const WEB_NO_OUTLINE: TextStyle =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : {};

interface OnboardingAuthFlowProps {
  initialPhone?: string;
  onAuthenticated: (fullPhone: string) => void;
}

export const OnboardingAuthFlow: React.FC<OnboardingAuthFlowProps> = ({
  initialPhone = '',
  onAuthenticated,
}) => {
  const { settings } = useBms();
  const [step, setStep] = useState<'welcome' | 'phone' | 'otp'>('welcome');
  const [countryIndex, setCountryIndex] = useState(0);
  const [phoneDigits, setPhoneDigits] = useState(
    initialPhone.replace(/\D/g, '').slice(-10)
  );
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendSec, setResendSec] = useState(30);
  const [tncOpen, setTncOpen] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const otpRefs = useRef<Array<React.ComponentRef<typeof TextInput> | null>>([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);

  const countryCode = COUNTRY_CODES[countryIndex];
  const isPhoneValid = phoneDigits.length === 10;
  const otpString = otpDigits.join('');
  const isOtpValid = otpString.length >= 4 && otpString.length <= 6;

  useEffect(() => {
    if (step !== 'otp' || resendSec <= 0) return;
    const t = setInterval(() => {
      setResendSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [step, resendSec]);

  const sendOtp = async () => {
    if (!isPhoneValid || sendingOtp) return;
    setSendingOtp(true);
    setPhoneError(null);
    setOtpError(null);
    const res = await sendDriverAppOtp(phoneDigits, settings.adminSyncUrl);
    setSendingOtp(false);
    if (!res.ok) {
      setPhoneError(res.error || 'Number not registered in Slick Admin.');
      return;
    }
    setOtpDigits(['', '', '', '', '', '']);
    setResendSec(30);
    setStep('otp');
    setTimeout(() => otpRefs.current[0]?.focus(), 80);
  };

  const verifyOtp = async () => {
    if (!isOtpValid || verifyingOtp) return;
    setVerifyingOtp(true);
    setOtpError(null);
    const res = await verifyDriverAppOtp(phoneDigits, otpString, settings.adminSyncUrl);
    setVerifyingOtp(false);
    if (res.verified) {
      onAuthenticated(`${countryCode} ${phoneDigits}`);
      return;
    }
    setOtpError(res.error || 'Invalid or expired OTP.');
  };

  const handleOtpDigitChange = (index: number, raw: string) => {
    setOtpError(null);
    const digits = raw.replace(/\D/g, '');

    // Handle full paste or autofill
    if (digits.length > 1) {
      const next = [0, 1, 2, 3, 4, 5].map((i) => digits[i] ?? '');
      setOtpDigits(next);
      const focusIdx = Math.min(5, digits.length - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...otpDigits];
    next[index] = digits;
    setOtpDigits(next);

    if (digits && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyPress = (index: number, key: string) => {
    if (key === 'Backspace' && !otpDigits[index] && index > 0) {
      const next = [...otpDigits];
      next[index - 1] = '';
      setOtpDigits(next);
      otpRefs.current[index - 1]?.focus();
    }
  };

  if (step === 'welcome') {
    return (
      <View style={styles.welcomeRoot}>
        <View style={styles.welcomeTopWhite}>
          <View style={styles.welcomeShadeLayer} pointerEvents="none">
            <Svg
              width="100%"
              height="100%"
              viewBox="0 0 375 300"
              preserveAspectRatio="none"
            >
              <Defs>
                <LinearGradient id="limeBaseShade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
                  <Stop offset="28%" stopColor="#EEFFA6" stopOpacity="0.25" />
                  <Stop offset="62%" stopColor="#D7FF3B" stopOpacity="0.72" />
                  <Stop offset="100%" stopColor="#C4FC08" stopOpacity="1" />
                </LinearGradient>
                <RadialGradient id="limeCenterGlow" cx="50%" cy="68%" r="58%">
                  <Stop offset="0%" stopColor="#D6FF2E" stopOpacity="0.65" />
                  <Stop offset="60%" stopColor="#E4FF7A" stopOpacity="0.22" />
                  <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="375" height="300" fill="url(#limeBaseShade)" />
              <Rect x="0" y="0" width="375" height="300" fill="url(#limeCenterGlow)" />
            </Svg>
          </View>

          <View style={styles.welcomeHeader}>
            <Image
              source={SLICK_LOGO_IMAGE}
              style={styles.welcomeBrandLogo}
              resizeMode="contain"
            />
          </View>

          <View style={styles.welcomeCopyWrap}>
            <Text style={styles.welcomeHeadlineDark}>Built for</Text>
            <Text style={styles.welcomeHeadlineLime}>a Cleaner,</Text>
            <Text style={styles.welcomeHeadlineDark}>Greener Future</Text>
          </View>

          <View style={styles.welcomeScooterWrap}>
            <Image
              source={SCOOTER_COCKPIT_IMAGE}
              style={styles.welcomeScooterImg}
              resizeMode="contain"
            />
          </View>
        </View>

        <View style={styles.welcomeFooter}>
          <View style={styles.welcomeArchWrap} pointerEvents="none">
            <Svg
              width="100%"
              height={36}
              viewBox="0 0 375 36"
              preserveAspectRatio="none"
            >
              <Path
                d="M0,18 Q0,34 18,30 L166,7 Q187.5,3 209,7 L357,30 Q375,34 375,18 L375,36 L0,36 Z"
                fill="#111317"
              />
            </Svg>
          </View>

          <TouchableOpacity
            style={styles.circleCta}
            activeOpacity={0.85}
            onPress={() => setStep('phone')}
          >
            <Ionicons name="arrow-forward" size={24} color="#111317" />
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.whiteRoot}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.authScroll}
        keyboardShouldPersistTaps="handled"
      >
        <View>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => setStep(step === 'otp' ? 'phone' : 'welcome')}
          >
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </TouchableOpacity>

          {step === 'phone' ? (
            <>
              <Text style={styles.authTitle}>Driver Login</Text>
              <Text style={styles.authSub}>
                Enter your Slick Admin registered mobile number to receive a 2Factor SMS OTP
              </Text>

              <View style={styles.phoneRow}>
                <TouchableOpacity
                  style={styles.countryBox}
                  onPress={() =>
                    setCountryIndex((prev) => (prev + 1) % COUNTRY_CODES.length)
                  }
                >
                  <Text style={styles.countryText}>{countryCode}</Text>
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={COLORS.textMuted}
                  />
                </TouchableOpacity>

                <TextInput
                  style={[
                    styles.phoneInput,
                    WEB_NO_OUTLINE,
                    focusedField === 'phone' && styles.inputFocusedBlack,
                  ]}
                  value={phoneDigits}
                  onFocus={() => setFocusedField('phone')}
                  onBlur={() => setFocusedField(null)}
                  onChangeText={(txt) => {
                    setPhoneError(null);
                    setPhoneDigits(txt.replace(/\D/g, '').slice(0, 10));
                  }}
                  placeholder="10-digit mobile number"
                  placeholderTextColor="#9CA3AF"
                  keyboardType="phone-pad"
                  maxLength={10}
                  autoFocus
                />
              </View>
              {phoneError ? <Text style={styles.errorText}>{phoneError}</Text> : null}
            </>
          ) : (
            <>
              <Text style={styles.authTitle}>Verify OTP</Text>
              <Text style={styles.authSub}>
                Enter the SMS OTP sent to {countryCode} {phoneDigits}
              </Text>

              <View style={styles.otpRow}>
                {[0, 1, 2, 3, 4, 5].map((idx) => {
                  const fieldKey = `otp-${idx}`;
                  const isFocused = focusedField === fieldKey;
                  const hasDigit = (otpDigits[idx] || '').length > 0;
                  return (
                    <TextInput
                      key={fieldKey}
                      ref={(el) => {
                        otpRefs.current[idx] = el;
                      }}
                      style={[
                        styles.otpBox,
                        WEB_NO_OUTLINE,
                        (isFocused || hasDigit) && styles.inputFocusedBlack,
                      ]}
                      value={otpDigits[idx] || ''}
                      onFocus={() => setFocusedField(fieldKey)}
                      onBlur={() => setFocusedField(null)}
                      onChangeText={(txt) => handleOtpDigitChange(idx, txt)}
                      onKeyPress={({ nativeEvent }) =>
                        handleOtpKeyPress(idx, nativeEvent.key)
                      }
                      placeholder="•"
                      placeholderTextColor="#9CA3AF"
                      keyboardType="number-pad"
                      maxLength={6}
                      selectTextOnFocus
                    />
                  );
                })}
              </View>

              {otpError ? <Text style={styles.errorText}>{otpError}</Text> : null}

              <View style={styles.resendRow}>
                {resendSec > 0 ? (
                  <Text style={styles.resendMuted}>
                    Resend OTP in {resendSec}s
                  </Text>
                ) : (
                  <TouchableOpacity onPress={() => void sendOtp()} disabled={sendingOtp}>
                    <Text style={styles.resendLink}>
                      {sendingOtp ? 'Sending...' : 'Resend OTP'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>

        <View style={styles.bottomCtaBlock}>
          {step === 'phone' ? (
            <TouchableOpacity
              style={[
                styles.continueBtn,
                isPhoneValid && !sendingOtp
                  ? styles.continueBtnActive
                  : styles.continueBtnDisabled,
              ]}
              disabled={!isPhoneValid || sendingOtp}
              onPress={() => void sendOtp()}
            >
              <Text
                style={[
                  styles.continueText,
                  isPhoneValid && !sendingOtp
                    ? styles.continueTextActive
                    : styles.continueTextDisabled,
                ]}
              >
                {sendingOtp ? 'Sending OTP...' : 'Continue'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.continueBtn,
                isOtpValid && !verifyingOtp
                  ? styles.continueBtnActive
                  : styles.continueBtnDisabled,
              ]}
              disabled={!isOtpValid || verifyingOtp}
              onPress={() => void verifyOtp()}
            >
              <Text
                style={[
                  styles.continueText,
                  isOtpValid && !verifyingOtp
                    ? styles.continueTextActive
                    : styles.continueTextDisabled,
                ]}
              >
                {verifyingOtp ? 'Verifying...' : 'Verify & Continue'}
              </Text>
            </TouchableOpacity>
          )}

          <Text style={styles.tncText}>
            By continuing, you agree to{' '}
            <Text style={styles.tncLink} onPress={() => setTncOpen(true)}>
              TnCs
            </Text>
          </Text>
        </View>
      </ScrollView>

      <Modal
        visible={tncOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTncOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Terms &amp; Conditions</Text>
            <Text style={styles.modalBody}>
              This app connects locally via Bluetooth Low Energy to your JBD
              Smart BMS to monitor battery state-of-charge, cell voltages,
              estimated range, and optional IoT telemetry sync. Verify MOSFET
              controls safely before toggling while riding or charging.
            </Text>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setTncOpen(false)}
            >
              <Text style={styles.modalCloseText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  welcomeRoot: {
    flex: 1,
    backgroundColor: '#111317',
  },
  welcomeTopWhite: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#FFFFFF',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 52,
    paddingHorizontal: 24,
    overflow: 'hidden',
  },
  welcomeShadeLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 310,
  },
  welcomeHeader: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeBrandLogo: {
    width: 190,
    height: 68,
  },
  welcomeCopyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  welcomeHeadlineDark: {
    color: '#111317',
    fontSize: 33,
    fontWeight: '800',
    lineHeight: 40,
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  welcomeHeadlineLime: {
    color: '#A7E624',
    fontSize: 33,
    fontWeight: '800',
    lineHeight: 40,
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  welcomeScooterWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: -10,
  },
  welcomeScooterImg: {
    width: '92%',
    maxWidth: 360,
    aspectRatio: 400 / 248,
  },
  welcomeFooter: {
    position: 'relative',
    height: 158,
    backgroundColor: '#111317',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 14,
  },
  welcomeArchWrap: {
    position: 'absolute',
    top: -35,
    left: 0,
    right: 0,
    height: 36,
  },
  circleCta: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: CTA_GREEN,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  whiteRoot: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  authScroll: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 28,
  },
  backBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    marginBottom: 18,
  },
  authTitle: {
    color: '#111827',
    fontSize: 27,
    fontWeight: '500',
    letterSpacing: -0.3,
  },
  authSub: {
    color: '#6B7280',
    fontSize: 14,
    marginTop: 8,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 28,
  },
  countryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    paddingHorizontal: 16,
    height: 54,
    minWidth: 92,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  countryText: {
    color: '#111827',
    fontSize: 16,
    fontWeight: '500',
  },
  phoneInput: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    paddingHorizontal: 16,
    height: 54,
    color: '#111827',
    fontSize: 16,
    fontWeight: '500',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  inputFocusedBlack: {
    borderColor: '#111827',
    backgroundColor: '#FFFFFF',
  },
  otpRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 22,
  },
  otpBox: {
    flex: 1,
    maxWidth: 52,
    height: 54,
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'transparent',
    color: '#111827',
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorText: {
    color: COLORS.red,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
  },
  resendRow: {
    marginTop: 14,
    alignItems: 'flex-start',
  },
  resendMuted: {
    color: '#9CA3AF',
    fontSize: 13,
  },
  resendLink: {
    color: '#15803D',
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  bottomCtaBlock: {
    paddingTop: 24,
  },
  continueBtn: {
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueBtnActive: {
    backgroundColor: CTA_GREEN,
  },
  continueBtnDisabled: {
    backgroundColor: '#E5E7EB',
  },
  continueText: {
    fontSize: 16,
    fontWeight: '600',
  },
  continueTextActive: {
    color: '#111827',
  },
  continueTextDisabled: {
    color: '#9CA3AF',
  },
  tncText: {
    color: '#6B7280',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 14,
  },
  tncLink: {
    textDecorationLine: 'underline',
    color: '#4B5563',
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
  },
  modalTitle: {
    color: '#111827',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  modalBody: {
    color: '#4B5563',
    fontSize: 13,
    lineHeight: 19,
  },
  modalCloseBtn: {
    marginTop: 16,
    backgroundColor: CTA_GREEN,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalCloseText: {
    color: '#111827',
    fontWeight: '700',
    fontSize: 14,
  },
});
