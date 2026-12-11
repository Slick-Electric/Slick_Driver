import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  DEFAULT_DRIVER_TERMS,
  fetchTermsAndConditions,
  TermsContent,
} from '../services/driverSyncService';
import { useBms } from '../store/BmsContext';

interface TermsAcceptanceScreenProps {
  onAccept: () => void;
}

export const TermsAcceptanceScreen: React.FC<TermsAcceptanceScreenProps> = ({
  onAccept,
}) => {
  const { settings } = useBms();
  const [terms, setTerms] = useState<TermsContent>(DEFAULT_DRIVER_TERMS);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetchTermsAndConditions(settings.adminSyncUrl);
        if (active) setTerms(res);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [settings.adminSyncUrl]);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.badge}>
          <Ionicons name="document-text-outline" size={18} color="#3F6212" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{terms.title}</Text>
          <Text style={styles.sub}>
            Please review and accept before continuing to Slick Driver.
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          {loading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="small" color="#3F6212" />
              <Text style={styles.loadingText}>Loading Terms &amp; Conditions...</Text>
            </View>
          ) : (
            <Text style={styles.bodyText}>{terms.content}</Text>
          )}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.checkRow}
          onPress={() => setChecked((prev) => !prev)}
          activeOpacity={0.8}
        >
          <View style={[styles.checkbox, checked && styles.checkboxActive]}>
            {checked ? (
              <Ionicons name="checkmark" size={15} color="#111827" />
            ) : null}
          </View>
          <Text style={styles.checkLabel}>
            I have read and accept the Terms &amp; Conditions
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.acceptBtn, !checked && styles.acceptBtnDisabled]}
          disabled={!checked}
          onPress={onAccept}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.acceptBtnText,
              !checked && styles.acceptBtnTextDisabled,
            ]}
          >
            Accept &amp; Continue
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#ECFCCB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#111827',
    fontSize: 18,
    fontWeight: '800',
  },
  sub: {
    color: '#4B5563',
    fontSize: 12.5,
    marginTop: 2,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 28,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
  },
  loadingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  loadingText: {
    color: '#4B5563',
    fontSize: 13,
    fontWeight: '600',
  },
  bodyText: {
    color: '#1F2937',
    fontSize: 14,
    lineHeight: 22,
  },
  footer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 18,
    gap: 14,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: '#C8F23A',
  },
  checkLabel: {
    flex: 1,
    color: '#111827',
    fontSize: 13,
    fontWeight: '600',
  },
  acceptBtn: {
    backgroundColor: '#C8F23A',
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnDisabled: {
    backgroundColor: '#E2E8F0',
  },
  acceptBtnText: {
    color: '#111827',
    fontSize: 15,
    fontWeight: '800',
  },
  acceptBtnTextDisabled: {
    color: '#94A3B8',
  },
});
