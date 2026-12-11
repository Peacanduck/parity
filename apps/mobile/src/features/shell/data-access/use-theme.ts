import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { useUniwind } from 'uniwind'

/** For places that need a raw colour (SVG, navigation). Keep in step with global.css. */
const LIGHT = {
  background: '#eef1f4',
  surface: '#ffffff',
  foreground: '#111c2e',
  muted: '#566579',
  border: '#d3dae3',
  success: '#0b7a55',
  warning: '#f0a202',
  danger: '#bc3a28',
}
const DARK: typeof LIGHT = {
  background: '#0c131f',
  surface: '#151f2f',
  foreground: '#e8eef6',
  muted: '#94a3b8',
  border: '#28364c',
  success: '#3fc08f',
  warning: '#f5b53d',
  danger: '#f07f6b',
}

export function useTheme() {
  const { theme } = useUniwind()
  const isLight = theme === 'light'
  const colors = isLight ? LIGHT : DARK

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => undefined)
  }, [colors.background])

  return { colors, isLight }
}
