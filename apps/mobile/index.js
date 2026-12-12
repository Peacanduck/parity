// index.js
import './polyfill'
// Background checks run without drawing a screen, so Expo Router never loads the app's layouts.
// The task must be defined here, where the bundle always starts.
import './src/features/alerts/background'
import 'expo-router/entry'
