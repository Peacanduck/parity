import '../global.css'

import {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  useFonts,
} from '@expo-google-fonts/archivo'
import * as SplashScreen from 'expo-splash-screen'
import { Stack } from 'expo-router/stack'
import { useEffect } from 'react'
import { Uniwind } from 'uniwind'

import { AlertsBridge } from '@/features/alerts/alerts-bridge'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useTheme } from '@/features/shell/data-access/use-theme'

void SplashScreen.preventAutoHideAsync()
// One look to polish: the navy theme matches the icon, whatever the phone is set to.
Uniwind.setTheme('dark')

export default function Layout() {
  const [loaded, error] = useFonts({ Archivo_400Regular, Archivo_500Medium, Archivo_600SemiBold, Archivo_700Bold })
  const ready = loaded || !!error

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync()
  }, [ready])

  if (!ready) return null
  return (
    <AppProviders>
      <Screens />
      <AlertsBridge />
    </AppProviders>
  )
}

function Screens() {
  const { colors } = useTheme()
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { color: colors.foreground, fontFamily: 'Archivo_600SemiBold' },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="asset/[id]" options={{ title: '' }} />
      <Stack.Screen name="trade/[id]" options={{ title: 'Trade' }} />
      <Stack.Screen name="alert/[id]" options={{ title: 'New price alert' }} />
    </Stack>
  )
}
