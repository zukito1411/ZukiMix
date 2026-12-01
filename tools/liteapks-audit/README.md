# LiteAPKs cleanup check

This local audit checks whether the LiteAPKs popup classes and companion-app download redirect can be removed from the specific YouTube Music 9.47.52 repack that was reviewed. It rebuilds the affected DEX in memory and checks its class definitions, LiteAPKs references, and checksum. The command prints the result and writes no APK.

Run from the repository root with Java 21. Put the Maven Central JARs for `org.smali:dexlib2:2.5.2`, `com.google.guava:guava:27.1-android`, and `com.google.code.findbugs:jsr305:3.0.2` in a local directory.

```sh
audit_dex=$(mktemp)
unzip -p "$uploaded_apk" classes7.dex > "$audit_dex" &&
  java -cp "$audit_jars/*" tools/liteapks-audit/CheckRemoval.java "$audit_dex"
rm -f -- "$audit_dex"
```

Set `uploaded_apk` to the original local copy and `audit_jars` to the JAR directory. The check expects a fixed input hash and reports 18 removed popup classes, one disabled redirect, and zero remaining LiteAPKs markers in the rebuilt DEX. This static check covers those specific modifications. Device playback and the behavior of the rest of the repack remain unverified.

The [ZukiMix APK branding tool](../apk-branding/) uses the same check to export the cleaned DEX while building the restyled variant.
