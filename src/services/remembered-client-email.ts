import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const REMEMBERED_CLIENT_EMAIL_KEY = 'nokory.remembered-client-email';

export async function getRememberedClientEmail(): Promise<string | null> {
  const email = Platform.OS === 'web'
    ? await AsyncStorage.getItem(REMEMBERED_CLIENT_EMAIL_KEY)
    : await SecureStore.getItemAsync(REMEMBERED_CLIENT_EMAIL_KEY);
  const normalizedEmail = email?.trim().toLowerCase();
  return normalizedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ? normalizedEmail
    : null;
}

export async function rememberClientEmail(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('No se pudo guardar un correo electrónico válido.');
  }

  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(REMEMBERED_CLIENT_EMAIL_KEY, normalizedEmail);
    return;
  }
  await SecureStore.setItemAsync(REMEMBERED_CLIENT_EMAIL_KEY, normalizedEmail);
}

export async function forgetClientEmail(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(REMEMBERED_CLIENT_EMAIL_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(REMEMBERED_CLIENT_EMAIL_KEY);
}
