import { Feather } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  visible: boolean;
  cardId: number | null;
  initialFront: string;
  initialBack: string;
  onRequestClose: () => void;
  onSave: (front: string, back: string) => Promise<void>;
};

export function EditCardModal({ visible, cardId, initialFront, initialBack, onRequestClose, onSave }: Props) {
  const theme = useTheme();
  const [front, setFront] = useState(initialFront);
  const [back, setBack] = useState(initialBack);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setFront(initialFront);
      setBack(initialBack);
      setSaving(false);
    }
  }, [visible, cardId, initialFront, initialBack]);

  const handleSave = useCallback(async () => {
    const f = front.trim();
    const b = back.trim();
    if (!f || !b || saving) {
      return;
    }
    setSaving(true);
    try {
      await onSave(f, b);
      onRequestClose();
    } finally {
      setSaving(false);
    }
  }, [back, front, onRequestClose, onSave, saving]);

  const inputStyle = [
    styles.input,
    {
      borderColor: theme.textSecondary,
      color: theme.text,
      backgroundColor: theme.background,
    },
  ];

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onRequestClose}>
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 48 : 0}>
        <View style={styles.root}>
          <Pressable
            style={[styles.backdrop, { backgroundColor: 'rgba(0,0,0,0.45)' }]}
            onPress={onRequestClose}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          />
          <View style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.textSecondary }]}>
          <View style={styles.headerRow}>
            <ThemedText type="subtitle" style={styles.title}>
              Edit card
            </ThemedText>
            <Pressable
              style={[styles.iconBtn, { borderColor: theme.textSecondary }]}
              onPress={onRequestClose}
              accessibilityRole="button"
              accessibilityLabel="Close">
              <Feather name="x" size={22} color={theme.text} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            <ThemedText type="smallBold" style={styles.label}>
              Front
            </ThemedText>
            <TextInput
              value={front}
              onChangeText={setFront}
              placeholder="Front (question)"
              placeholderTextColor={theme.textSecondary}
              style={inputStyle}
              multiline
              editable={!saving}
            />
            <ThemedText type="smallBold" style={styles.label}>
              Back
            </ThemedText>
            <TextInput
              value={back}
              onChangeText={setBack}
              placeholder="Back (answer)"
              placeholderTextColor={theme.textSecondary}
              style={[inputStyle, styles.answerInput]}
              multiline
              editable={!saving}
            />
            <Pressable
              style={[
                styles.saveBtn,
                { borderColor: theme.text, opacity: saving || !front.trim() || !back.trim() ? 0.45 : 1 },
              ]}
              onPress={handleSave}
              disabled={saving || !front.trim() || !back.trim()}
              accessibilityRole="button"
              accessibilityLabel="Save card">
              {saving ? (
                <ActivityIndicator color={theme.text} />
              ) : (
                <ThemedText type="smallBold">Save</ThemedText>
              )}
            </Pressable>
          </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  kav: {
    flex: 1,
  },
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    maxHeight: '88%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  title: {
    flex: 1,
    minWidth: 0,
  },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
  scrollContent: {
    gap: 8,
    paddingBottom: 8,
  },
  label: {
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  answerInput: {
    minHeight: 120,
  },
  saveBtn: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
});
