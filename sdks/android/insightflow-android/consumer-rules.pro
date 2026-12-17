# Libraries the SDK uses when the app has them, and does without when it doesn't.
-dontwarn androidx.annotation.**
-dontwarn androidx.compose.**
-dontwarn androidx.fragment.**
-dontwarn androidx.navigation.**

# Screens are named after the fragments that show them, so those names must survive. Activities keep theirs anyway.
-keepnames class * extends androidx.fragment.app.Fragment
