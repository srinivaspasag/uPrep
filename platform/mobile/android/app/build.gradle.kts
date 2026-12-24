import java.util.Properties
import java.io.FileInputStream

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
}

// Load signing secrets from keystore.properties (kept out of git). Release builds
// are only signed when this file is present; otherwise they build unsigned.
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) load(FileInputStream(keystorePropsFile))
}

android {
    namespace = "in.uprep.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "in.uprep.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 18
        versionName = "1.17"
    }

    signingConfigs {
        if (keystorePropsFile.exists()) {
            create("release") {
                storeFile = file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (keystorePropsFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
    composeOptions {
        // Compatible with Kotlin 1.9.24 (see plugins block in the root build.gradle.kts).
        kotlinCompilerExtensionVersion = "1.5.14"
    }
    packaging {
        resources.excludes.add("/META-INF/{AL2.0,LGPL2.1}")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.activity:activity-ktx:1.9.1")

    // Compose — native screens (login, courses, folder browse, player).
    val composeBom = platform("androidx.compose:compose-bom:2024.06.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.1")
    implementation("androidx.navigation:navigation-compose:2.7.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.4")
    debugImplementation("androidx.compose.ui:ui-tooling")

    // Networking — Retrofit/OkHttp talk to platform/web's JSON API directly.
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-gson:2.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")

    // Session persistence (login result + auth cookie).
    implementation("androidx.datastore:datastore-preferences:1.1.1")

    // Video playback for uploaded MP4s (YouTube/Vimeo embeds use the WebView fallback).
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-ui:1.4.1")

    // Image loading (course/content thumbnails).
    implementation("io.coil-kt:coil-compose:2.6.0")

    // Formulas in Aira's answers: drawn natively (no WebView) — Markwon + JLaTeXMath
    implementation("io.noties.markwon:core:4.6.2")
    implementation("io.noties.markwon:ext-latex:4.6.2")
    implementation("io.noties.markwon:inline-parser:4.6.2")
    implementation("io.noties.markwon:ext-tables:4.6.2")
    implementation("ru.noties:jlatexmath-android-font-greek:0.2.0")  // Greek letters (π, Ω, λ, α ...)

    // SD-card offline reader: browsing a removable card's folder (Storage
    // Access Framework) needs DocumentFile — plain java.io.File paths aren't
    // reliably usable for external/removable storage past Android 10.
    implementation("androidx.documentfile:documentfile:1.0.1")

    // Offline downloads: background work + local persistence + encrypted storage.
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // Native YouTube playback (replaces the WebView iframe embed) — actively
    // maintained IFrame-API wrapper with correct fullscreen/lifecycle handling.
    implementation("com.pierfrancescosoffritti.androidyoutubeplayer:core:12.1.2")
}
