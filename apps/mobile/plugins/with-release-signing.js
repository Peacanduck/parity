const { withAppBuildGradle } = require('expo/config-plugins')

const MARKER = '// parity: release signing'

/**
 * Signs release builds with a key kept outside the repo. Point Gradle at its settings file:
 *   ./gradlew assembleRelease -PparityKeystore=C:/path/to/keystore.properties
 * Without it the build still works, signed with the debug key, but wallets can't verify the app.
 */
module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let gradle = mod.modResults.contents
    if (gradle.includes(MARKER)) return mod

    const replaceOnce = (from, to) => {
      if (!from.test(gradle)) throw new Error('with-release-signing: app/build.gradle has changed')
      gradle = gradle.replace(from, to)
    }
    replaceOnce(
      /signingConfigs \{\r?\n/,
      (match) => `${MARKER}
    def parityKeystore = findProperty('parityKeystore')
    ${match}        if (parityKeystore) {
            release {
                def settings = new Properties()
                file(parityKeystore).withInputStream { settings.load(it) }
                storeFile file(settings.storeFile)
                storePassword settings.storePassword
                keyAlias settings.keyAlias
                keyPassword settings.keyPassword
            }
        }
`,
    )
    replaceOnce(
      /(buildTypes \{[\s\S]*?release \{[\s\S]*?signingConfig )signingConfigs\.debug/,
      (_, before) => `${before}parityKeystore ? signingConfigs.release : signingConfigs.debug`,
    )
    mod.modResults.contents = gradle
    return mod
  })
}
