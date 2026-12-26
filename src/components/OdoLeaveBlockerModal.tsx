import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { DriverRequestItem } from '../protocol/types';
import {
  fetchDriverRequests,
  updateDriverRequestOdo,
} from '../services/driverSyncService';
import {
  getRequiredLeaveOdoStep,
  type RequiredLeaveOdoStep,
} from '../services/leaveOdoWindow';

function formatYmd(ymd?: string): string {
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

interface OdoLeaveBlockerModalProps {
  phone: string;
  adminSyncUrl?: string;
}

export const OdoLeaveBlockerModal: React.FC<OdoLeaveBlockerModalProps> = ({
  phone,
  adminSyncUrl,
}) => {
  const [pendingReq, setPendingReq] = useState<DriverRequestItem | null>(null);
  const [pendingStep, setPendingStep] = useState<RequiredLeaveOdoStep>(null);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [odoKmText, setOdoKmText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkRequests = React.useCallback(async () => {
    const clean = (phone || '').replace(/\D/g, '').slice(-10);
    if (clean.length !== 10) return;
    try {
      const list = await fetchDriverRequests(phone, adminSyncUrl);
      const now = new Date();
      let matchedReq: DriverRequestItem | null = null;
      let matchedStep: RequiredLeaveOdoStep = null;
      for (const r of list) {
        const step = getRequiredLeaveOdoStep(r, now);
        if (step) {
          matchedReq = r;
          matchedStep = step;
          break;
        }
      }
      setPendingStep(matchedStep);
      setPendingReq((prev) => {
        if (!matchedReq) return null;
        if (prev && prev.id === matchedReq.id && prev.odoStage === matchedReq.odoStage) {
          return prev;
        }
        setPhotoDataUrl(null);
        setOdoKmText('');
        setError(null);
        return matchedReq;
      });
    } catch {
      // Ignore offline polling error
    }
  }, [phone, adminSyncUrl]);

  useEffect(() => {
    void checkRequests();
    const timer = setInterval(() => {
      void checkRequests();
    }, 20000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkRequests();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [checkRequests]);

  if (!pendingReq || !pendingStep) return null;

  const isAfter = pendingStep === 'after';

  const takeLivePhoto = async () => {
    setError(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError('Camera permission is required to take a live odometer photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.45,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        if (asset.base64) {
          const mime = asset.mimeType || 'image/jpeg';
          setPhotoDataUrl(`data:${mime};base64,${asset.base64}`);
        } else if (asset.uri) {
          setPhotoDataUrl(asset.uri);
        }
      }
    } catch {
      setError('Unable to open camera. Please allow camera access and try again.');
    }
  };

  const handleSubmit = async () => {
    if (!photoDataUrl) {
      setError('Please upload a clear photo of your vehicle odometer to continue.');
      return;
    }
    const kmVal = odoKmText.trim() ? Number(odoKmText.trim()) : undefined;
    if (kmVal !== undefined && (Number.isNaN(kmVal) || kmVal < 0)) {
      setError('Enter a valid odometer reading in km.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const nowIso = new Date().toISOString();
    const updated = await updateDriverRequestOdo(
      pendingReq.id,
      isAfter
        ? {
            odoStage: 'after_submitted',
            afterOdoPhotoUrl: photoDataUrl,
            afterOdoKm: kmVal,
            afterOdoSubmittedAt: nowIso,
          }
        : {
            odoStage: 'before_submitted',
            beforeOdoPhotoUrl: photoDataUrl,
            beforeOdoKm: kmVal,
            beforeOdoSubmittedAt: nowIso,
          },
      adminSyncUrl
    );
    setSubmitting(false);
    if (!updated) {
      setError('Upload failed. Check your internet connection and try again.');
      return;
    }
    setPendingReq(null);
    setPhotoDataUrl(null);
    setOdoKmText('');
    void checkRequests();
  };

  return (
    <Modal visible transparent={false} animationType="slide" onRequestClose={() => undefined}>
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={require('../../assets/splash-icon.png')}
            style={styles.logo}
            resizeMode="contain"
          />

          <Text style={styles.title}>
            {isAfter ? 'Return Odometer Photo Required' : 'Odometer Photo Required'}
          </Text>
          <Text style={styles.subtitle}>
            {isAfter
              ? `Your leave (${formatYmd(pendingReq.fromDate)} – ${formatYmd(pendingReq.toDate || pendingReq.fromDate)}) has ended. You must upload your return odometer photo to get final approval and waive billing for those leave day(s).`
              : `Today you requested a leave (${formatYmd(pendingReq.fromDate)} – ${formatYmd(pendingReq.toDate || pendingReq.fromDate)}), so you must upload a starting odometer photo to get approval.`}
          </Text>

          {pendingReq.adminNote ? (
            <View style={styles.noteBox}>
              <Text style={styles.noteLabel}>Admin Note</Text>
              <Text style={styles.noteText}>{pendingReq.adminNote}</Text>
            </View>
          ) : null}

          <View style={styles.card}>
            {photoDataUrl ? (
              <View style={styles.previewWrap}>
                <Image
                  source={{ uri: photoDataUrl }}
                  style={styles.previewImg}
                  resizeMode="cover"
                />
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => setPhotoDataUrl(null)}
                >
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.placeholderBox}>
                <Ionicons name="camera-outline" size={38} color="#64748B" />
                <Text style={styles.placeholderText}>
                  Take a live camera photo showing your odometer reading
                </Text>
              </View>
            )}

            <View style={styles.btnRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => void takeLivePhoto()}
                activeOpacity={0.85}
              >
                <Ionicons name="camera" size={18} color="#0F172A" />
                <Text style={styles.secondaryBtnText}>
                  {photoDataUrl ? 'Retake Live Photo' : 'Take Live Photo'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={styles.inputLabel}>
                Odometer Reading in km (Optional)
              </Text>
              <TextInput
                style={styles.input}
                value={odoKmText}
                onChangeText={(txt) => {
                  setOdoKmText(txt.replace(/[^0-9.]/g, ''));
                  if (error) setError(null);
                }}
                keyboardType="numeric"
                placeholder="e.g. 1245"
                placeholderTextColor="#94A3B8"
              />
            </View>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <TouchableOpacity
            style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
            disabled={submitting}
            onPress={() => void handleSubmit()}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#0F172A" />
            ) : (
              <Ionicons name="checkmark-circle" size={20} color="#0F172A" />
            )}
            <Text style={styles.submitBtnText}>
              {submitting
                ? 'Uploading...'
                : isAfter
                  ? 'Submit Return Odometer Photo'
                  : 'Submit Starting Odometer Photo'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 22,
    gap: 14,
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  logo: {
    width: 176,
    height: 58,
    alignSelf: 'flex-start',
    marginLeft: -8,
    marginBottom: 4,
  },
  title: {
    color: '#0F172A',
    fontSize: 24,
    fontWeight: '900',
  },
  subtitle: {
    color: '#475569',
    fontSize: 14,
    lineHeight: 20,
  },
  noteBox: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 2,
  },
  noteLabel: {
    color: '#92400E',
    fontSize: 10.5,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  noteText: {
    color: '#78350F',
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 20,
    padding: 16,
    gap: 14,
  },
  placeholderBox: {
    height: 190,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  placeholderText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  previewWrap: {
    position: 'relative',
  },
  previewImg: {
    width: '100%',
    height: 210,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
  },
  removeBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingVertical: 11,
  },
  secondaryBtnText: {
    color: '#0F172A',
    fontSize: 13,
    fontWeight: '700',
  },
  inputLabel: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '700',
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#C8F23A',
    borderRadius: 16,
    paddingVertical: 15,
  },
  submitBtnText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
});
