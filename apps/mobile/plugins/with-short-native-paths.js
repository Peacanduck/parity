const { withProjectBuildGradle } = require('expo/config-plugins')

const MARKER = '// parity: short native build paths'

/**
 * Windows refuses paths over 260 characters, and native modules nest their full source path
 * inside node_modules/<name>/android/.cxx. Building them all in <repo>/.cxx keeps paths short.
 */
module.exports = function withShortNativePaths(config) {
  return withProjectBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(MARKER)) {
      const block = `${MARKER}
subprojects { sub ->
  ['com.android.library', 'com.android.application'].each { id ->
    sub.plugins.withId(id) {
      sub.android.externalNativeBuild.cmake.buildStagingDirectory =
        new File(rootDir, "../../../.cxx/" + Integer.toHexString(sub.path.hashCode())).canonicalFile
      // CMake hashes the folder part of paths over this limit. Any lower and it has no room to.
      sub.android.defaultConfig.externalNativeBuild.cmake.arguments '-DCMAKE_OBJECT_PATH_MAX=259'
    }
  }
}

`
      // Must come before the root plugins, which configure every module as soon as they are applied.
      const anchor = 'apply plugin: "expo-root-project"'
      if (!mod.modResults.contents.includes(anchor))
        throw new Error('with-short-native-paths: build.gradle has changed')
      mod.modResults.contents = mod.modResults.contents.replace(anchor, () => block + anchor)
    }
    return mod
  })
}
