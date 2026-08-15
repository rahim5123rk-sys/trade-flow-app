import { Redirect } from 'expo-router';
import React from 'react';
import { useAuth } from '../src/context/AuthContext';

export default function Index() {
  const { session, isLoading } = useAuth();

  // Render nothing while auth resolves — the native splash screen stays up
  // (RootLayout hides it once isLoading is false), so there's no second
  // in-app logo screen. Splash hands straight off to the destination.
  if (isLoading) {
    return null;
  }

  // Redirect everyone to the new unified dashboard
  if (session) {
    return <Redirect href={"/(app)/dashboard" as any} />;
  }

  return <Redirect href="/(auth)/login" />;
}