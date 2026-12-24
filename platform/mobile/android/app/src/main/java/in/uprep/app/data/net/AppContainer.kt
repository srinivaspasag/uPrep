package `in`.uprep.app.data.net

import android.content.Context
import `in`.uprep.app.data.api.AuthApi
import `in`.uprep.app.data.api.LearnApi
import `in`.uprep.app.data.api.SellerApi
import `in`.uprep.app.data.api.TestsApi
import `in`.uprep.app.data.offline.AppDatabase
import `in`.uprep.app.data.offline.OfflineTestRepository
import `in`.uprep.app.data.sdcard.DeviceIdStore
import `in`.uprep.app.data.sdcard.SdCardRepository
import `in`.uprep.app.data.session.CookieStore
import `in`.uprep.app.data.session.SessionStore
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

// Manual DI container (no framework — the app is small enough that Hilt/Koin
// would be pure overhead). One instance lives on the Application, everything
// below is a cheap singleton built from it.
class AppContainer(context: Context) {
    val cookieStore = CookieStore(context)
    val sessionStore = SessionStore(context)
    val cookieJar = AppCookieJar(cookieStore)

    private val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        // This app version draws formulas itself, so the server sends the original LaTeX
        // (older versions, without this header, get readable symbols instead).
        .addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("X-UPrep-Math", "latex").build()) }
        // Network interceptor, not application: the Cookie header is only
        // added after application interceptors run (OkHttp's BridgeInterceptor).
        .addNetworkInterceptor(SessionExpiry.interceptor)
        // photos / voice upload and are read on the server: allow longer than
        // OkHttp's 10 s default on slow connections
        .connectTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(45, java.util.concurrent.TimeUnit.SECONDS)
        .writeTimeout(60, java.util.concurrent.TimeUnit.SECONDS)
        .addInterceptor(
            HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC }
        )
        .build()

    private val retrofit: Retrofit = Retrofit.Builder()
        .baseUrl(NetworkConfig.BASE_URL)
        .client(okHttpClient)
        .addConverterFactory(GsonConverterFactory.create())
        .build()

    val authApi: AuthApi = retrofit.create(AuthApi::class.java)
    val learnApi: LearnApi = retrofit.create(LearnApi::class.java)
    val sellerApi: SellerApi = retrofit.create(SellerApi::class.java)
    val testsApi: TestsApi = retrofit.create(TestsApi::class.java)
    val sdCardRepository = SdCardRepository(context)
    val deviceIdStore = DeviceIdStore(context)
    val offlineTestRepository = OfflineTestRepository(AppDatabase.get(context).offlineTestDao(), testsApi, context.applicationContext)

    // Absolute URL for a possibly-relative content path (e.g. "/uploads/x.mp4").
    fun absoluteUrl(path: String): String =
        if (path.startsWith("http://") || path.startsWith("https://")) path
        else NetworkConfig.BASE_URL + path
}
