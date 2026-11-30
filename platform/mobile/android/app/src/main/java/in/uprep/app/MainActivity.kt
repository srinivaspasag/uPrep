package `in`.uprep.app

import `in`.uprep.app.data.net.SessionExpiry
import `in`.uprep.app.ui.profile.ProfileScreen
import `in`.uprep.app.ui.profile.ProfileViewModel
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import `in`.uprep.app.data.session.UserSession
import `in`.uprep.app.ui.activity.ActivityScreen
import `in`.uprep.app.ui.activity.ActivityViewModel
import `in`.uprep.app.ui.analytics.AnalyticsScreen
import `in`.uprep.app.ui.analytics.AnalyticsViewModel
import `in`.uprep.app.ui.analytics.TestReportScreen
import `in`.uprep.app.ui.analytics.TestReportViewModel
import `in`.uprep.app.ui.courses.CourseListScreen
import `in`.uprep.app.ui.courses.CoursesViewModel
import `in`.uprep.app.ui.courses.FolderBrowseScreen
import `in`.uprep.app.ui.courses.FolderBrowseViewModel
import `in`.uprep.app.ui.doubts.DoubtDetailScreen
import `in`.uprep.app.ui.doubts.DoubtDetailViewModel
import `in`.uprep.app.ui.doubts.DoubtsListScreen
import `in`.uprep.app.ui.doubts.DoubtsListViewModel
import `in`.uprep.app.ui.login.LoginScreen
import `in`.uprep.app.ui.login.LoginViewModel
import `in`.uprep.app.ui.offline.NativeTestScreen
import `in`.uprep.app.ui.offline.NativeTestViewModel
import `in`.uprep.app.ui.offline.OfflineTestsScreen
import `in`.uprep.app.ui.offline.OfflineTestsViewModel
import `in`.uprep.app.ui.player.DocumentViewerScreen
import `in`.uprep.app.ui.player.VideoPlayerScreen
import `in`.uprep.app.ui.sdcard.SdCardDocumentScreen
import `in`.uprep.app.ui.sdcard.SdCardScreen
import `in`.uprep.app.ui.sdcard.SdCardVideoScreen
import `in`.uprep.app.ui.sdcard.SdCardViewModel
import `in`.uprep.app.ui.theme.UPrepTheme
import `in`.uprep.app.ui.webview.WebViewFallbackScreen
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.io.File

// Full URLs (https://vimeo.com/12345, containing multiple internal "/")
// passed as nav-graph query args get silently truncated at an internal
// slash by AndroidX Navigation's route matching — found live: a video's
// url arrived at VideoPlayerScreen as bare "https://vimeo.com" with the
// video id lost, even though Uri.encode() was already applied. Base64
// (URL-safe alphabet, no "/" or "+") sidesteps the whole class of bug —
// the encoded token has no characters Navigation's route parser treats
// specially.
private fun b64encode(s: String): String = Base64.encodeToString(s.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
private fun b64decode(s: String): String = String(Base64.decode(s, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))

private object Routes {
    const val LOGIN = "login"
    const val COURSES = "courses"
    const val FOLDER = "folder/{folderId}?own={own}"
    const val PLAYER = "player?contentId={contentId}&name={name}&url={url}&embedUrl={embedUrl}&provider={provider}"
    const val DOCUMENT = "document?contentId={contentId}&name={name}&url={url}"
    const val SD_CARD = "sdcard"
    const val SD_PLAYER = "sdplayer?name={name}&path={path}"
    const val SD_DOCUMENT = "sddocument?name={name}&path={path}"
    const val WEBVIEW = "webview?path={path}"
    const val DOUBTS = "doubts"
    const val DOUBT_DETAIL = "doubts/{id}"
    const val ANALYTICS = "analytics"
    const val PROFILE = "profile"
    const val ACTIVITY = "activity"
    const val OFFLINE_TESTS = "offlineTests"
    const val NATIVE_TEST = "nativeTest/{testId}"
    const val TEST_REPORT = "testReport/{testId}?name={name}"

    fun doubtDetail(id: String) = "doubts/$id"
    fun folder(id: String, own: Boolean = false) = "folder/$id?own=$own"
    fun sdPlayer(name: String, path: String) = "sdplayer?name=${b64encode(name)}&path=${b64encode(path)}"
    fun sdDocument(name: String, path: String) = "sddocument?name=${b64encode(name)}&path=${b64encode(path)}"
    fun nativeTest(testId: String) = "nativeTest/${b64encode(testId)}"
    fun testReport(testId: String, name: String) = "testReport/${Uri.encode(testId)}?name=${b64encode(name)}"
    fun player(contentId: String, name: String, url: String?, embedUrl: String?, provider: String?) =
        "player?contentId=${Uri.encode(contentId)}&name=${Uri.encode(name)}" +
            "&url=${b64encode(url ?: "")}&embedUrl=${b64encode(embedUrl ?: "")}" +
            "&provider=${Uri.encode(provider ?: "")}"
    fun document(contentId: String, name: String, url: String) =
        "document?contentId=${Uri.encode(contentId)}&name=${Uri.encode(name)}&url=${b64encode(url)}"
    fun webview(path: String? = null) = "webview?path=${Uri.encode(path ?: "")}"
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val container = (application as UPrepApplication).container

        setContent {
            UPrepTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    val navController = rememberNavController()
                    val scope = rememberCoroutineScope()

                    // Clears the cached session/cookie and returns to login —
                    // the only way to switch accounts on the same device,
                    // since a saved session otherwise auto-resumes on every
                    // launch (see initialSession below).
                    val logout: () -> Unit = {
                        scope.launch {
                            container.sessionStore.clear()
                            container.cookieJar.clear()
                            navController.navigate(Routes.LOGIN) {
                                popUpTo(navController.graph.findStartDestination().id) { inclusive = true }
                            }
                        }
                    }

                    // Saved login refused by the server (expired after 7 days) —
                    // same as logout, plus a note on the login screen saying why.
                    var sessionExpired by remember { mutableStateOf(false) }
                    LaunchedEffect(Unit) {
                        SessionExpiry.events.collect {
                            if (navController.currentDestination?.route == Routes.LOGIN) return@collect
                            container.sessionStore.clear()
                            container.cookieJar.clear()
                            sessionExpired = true
                            navController.navigate(Routes.LOGIN) {
                                popUpTo(navController.graph.findStartDestination().id) { inclusive = true }
                            }
                        }
                    }

                    // Resolve any existing session before deciding the start
                    // screen — null while we haven't checked yet, then either
                    // a UserSession or explicit "none". This is a pure local
                    // DataStore read, so it works with no connectivity too.
                    var initialSession by remember { mutableStateOf<UserSession?>(null) }
                    var resolved by remember { mutableStateOf(false) }
                    LaunchedEffect(Unit) {
                        initialSession = container.sessionStore.session.first()
                        resolved = true
                    }

                    if (!resolved) return@Surface

                    NavHost(
                        navController = navController,
                        startDestination = if (initialSession != null) routeFor(initialSession!!) else Routes.LOGIN
                    ) {
                        composable(Routes.LOGIN) {
                            LoginScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = LoginViewModel.Factory(
                                        applicationContext, container.authApi, container.sessionStore
                                    )
                                ),
                                notice = if (sessionExpired) "Your login has expired. Please sign in again." else null,
                                onLoginSuccess = { session ->
                                    sessionExpired = false
                                    initialSession = session
                                    navController.navigate(routeFor(session)) {
                                        popUpTo(Routes.LOGIN) { inclusive = true }
                                    }
                                }
                            )
                        }

                        composable(Routes.COURSES) {
                            CourseListScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = CoursesViewModel.Factory(container.learnApi)
                                ),
                                onOpenCourse = { course, own -> navController.navigate(Routes.folder(course.id, own)) },
                                // Same destinations as a chapter's items (FolderBrowseScreen below).
                                onOpenItem = { item ->
                                    when (item.type) {
                                        "VIDEO" -> navController.navigate(
                                            Routes.player(
                                                contentId = item.id,
                                                name = item.name,
                                                url = item.url?.let(container::absoluteUrl),
                                                embedUrl = item.embedUrl,
                                                provider = item.provider
                                            )
                                        )
                                        "TEST" -> navController.navigate(Routes.webview("/test/${item.id}"))
                                        else -> item.url?.let(container::absoluteUrl)?.let { url ->
                                            navController.navigate(Routes.document(item.id, item.name, url))
                                        }
                                    }
                                },
                                onOpenSdCard = { navController.navigate(Routes.SD_CARD) },
                                onOpenOfflineTests = { navController.navigate(Routes.OFFLINE_TESTS) },
                                onOpenDoubts = { navController.navigate(Routes.DOUBTS) },
                                onOpenAnalytics = { navController.navigate(Routes.ANALYTICS) },
                                onOpenActivity = { navController.navigate(Routes.ACTIVITY) },
                                onOpenProfile = { navController.navigate(Routes.PROFILE) },
                                onLogout = logout
                            )
                        }

                        composable(Routes.DOUBTS) {
                            DoubtsListScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = DoubtsListViewModel.Factory(container.learnApi)
                                ),
                                onOpenDoubt = { id -> navController.navigate(Routes.doubtDetail(id)) },
                                onBack = { navController.popBackStack() }
                            )
                        }

                        composable(
                            route = Routes.DOUBT_DETAIL,
                            arguments = listOf(navArgument("id") { type = NavType.StringType })
                        ) { backStackEntry ->
                            val id = backStackEntry.arguments?.getString("id") ?: return@composable
                            DoubtDetailScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = DoubtDetailViewModel.Factory(container.learnApi, id)
                                ),
                                onBack = { navController.popBackStack() }
                            )
                        }

                        composable(Routes.PROFILE) {
                            ProfileScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = ProfileViewModel.Factory(container.learnApi, container.sessionStore)
                                ),
                                onBack = { navController.popBackStack() },
                                onLogout = logout
                            )
                        }

                        composable(Routes.ANALYTICS) {
                            AnalyticsScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = AnalyticsViewModel.Factory(container.learnApi)
                                ),
                                onBack = { navController.popBackStack() },
                                onOpenTest = { testId, name -> navController.navigate(Routes.testReport(testId, name)) }
                            )
                        }

                        composable(
                            route = Routes.TEST_REPORT,
                            arguments = listOf(
                                navArgument("testId") { type = NavType.StringType },
                                navArgument("name") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { backStackEntry ->
                            val testId = backStackEntry.arguments?.getString("testId") ?: return@composable
                            val name = backStackEntry.arguments?.getString("name")?.let { runCatching { b64decode(it) }.getOrDefault("") } ?: ""
                            TestReportScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    key = "report-$testId",
                                    factory = TestReportViewModel.Factory(container.learnApi, testId)
                                ),
                                title = name,
                                onBack = { navController.popBackStack() }
                            )
                        }

                        composable(Routes.ACTIVITY) {
                            ActivityScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = ActivityViewModel.Factory(container.learnApi)
                                ),
                                onBack = { navController.popBackStack() }
                            )
                        }

                        composable(Routes.SD_CARD) {
                            SdCardScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = SdCardViewModel.Factory(
                                        container.sdCardRepository, container.sellerApi, container.deviceIdStore, container.sessionStore
                                    )
                                ),
                                repository = container.sdCardRepository,
                                offlineTests = container.offlineTestRepository,
                                onOpenVideo = { name, file -> navController.navigate(Routes.sdPlayer(name, file.absolutePath)) },
                                onOpenTest = { testId -> navController.navigate(Routes.nativeTest(testId)) },
                                onOpenDocument = { name, file -> navController.navigate(Routes.sdDocument(name, file.absolutePath)) }
                            )
                        }

                        composable(
                            route = Routes.SD_PLAYER,
                            arguments = listOf(
                                navArgument("name") { type = NavType.StringType; defaultValue = "" },
                                navArgument("path") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { backStackEntry ->
                            val args = backStackEntry.arguments
                            val path = args?.getString("path")?.let(::b64decode).orEmpty()
                            if (path.isNotEmpty()) {
                                SdCardVideoScreen(name = args?.getString("name")?.let(::b64decode).orEmpty(), file = File(path))
                            }
                        }

                        composable(
                            route = Routes.SD_DOCUMENT,
                            arguments = listOf(
                                navArgument("name") { type = NavType.StringType; defaultValue = "" },
                                navArgument("path") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { backStackEntry ->
                            val args = backStackEntry.arguments
                            val path = args?.getString("path")?.let(::b64decode).orEmpty()
                            if (path.isNotEmpty()) {
                                SdCardDocumentScreen(name = args?.getString("name")?.let(::b64decode).orEmpty(), file = File(path))
                            }
                        }

                        composable(
                            route = Routes.FOLDER,
                            arguments = listOf(
                                navArgument("folderId") { type = NavType.StringType },
                                navArgument("own") { type = NavType.BoolType; defaultValue = false }
                            )
                        ) { backStackEntry ->
                            val folderId = backStackEntry.arguments?.getString("folderId") ?: return@composable
                            val own = backStackEntry.arguments?.getBoolean("own") ?: false
                            FolderBrowseScreen(
                                folderId = folderId,
                                own = own,
                                viewModelFactory = FolderBrowseViewModel.Factory(container.learnApi, folderId, own),
                                onOpenSubfolder = { id -> navController.navigate(Routes.folder(id, own)) },
                                onOpenVideo = { item ->
                                    navController.navigate(
                                        Routes.player(
                                            contentId = item.id,
                                            name = item.name,
                                            url = item.url?.let(container::absoluteUrl),
                                            embedUrl = item.embedUrl,
                                            provider = item.provider
                                        )
                                    )
                                },
                                onOpenDocument = { item ->
                                    val url = item.url?.let(container::absoluteUrl) ?: return@FolderBrowseScreen
                                    navController.navigate(Routes.document(item.id, item.name, url))
                                },
                                onOpenTest = { item -> navController.navigate(Routes.webview("/test/${item.id}")) },
                                onDownloadTest = { item -> scope.launch { container.offlineTestRepository.downloadTest(item.id) } }
                            )
                        }

                        composable(
                            route = Routes.PLAYER,
                            arguments = listOf(
                                navArgument("contentId") { type = NavType.StringType; defaultValue = "" },
                                navArgument("name") { type = NavType.StringType; defaultValue = "" },
                                navArgument("url") { type = NavType.StringType; defaultValue = "" },
                                navArgument("embedUrl") { type = NavType.StringType; defaultValue = "" },
                                navArgument("provider") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { backStackEntry ->
                            val args = backStackEntry.arguments
                            VideoPlayerScreen(
                                contentId = args?.getString("contentId").orEmpty(),
                                name = args?.getString("name").orEmpty(),
                                directUrl = args?.getString("url")?.let(::b64decode)?.takeIf { it.isNotEmpty() },
                                embedUrl = args?.getString("embedUrl")?.let(::b64decode)?.takeIf { it.isNotEmpty() },
                                provider = args?.getString("provider")?.takeIf { it.isNotEmpty() }
                            )
                        }

                        composable(
                            route = Routes.DOCUMENT,
                            arguments = listOf(
                                navArgument("contentId") { type = NavType.StringType; defaultValue = "" },
                                navArgument("name") { type = NavType.StringType; defaultValue = "" },
                                navArgument("url") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { backStackEntry ->
                            val args = backStackEntry.arguments
                            DocumentViewerScreen(
                                contentId = args?.getString("contentId").orEmpty(),
                                name = args?.getString("name").orEmpty(),
                                remoteUrl = args?.getString("url")?.let(::b64decode).orEmpty()
                            )
                        }

                        composable(Routes.OFFLINE_TESTS) {
                            OfflineTestsScreen(
                                viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                    factory = OfflineTestsViewModel.Factory(container.offlineTestRepository)
                                ),
                                onOpenTest = { test -> navController.navigate(Routes.nativeTest(test.testId)) }
                            )
                        }

                        composable(
                            route = Routes.NATIVE_TEST,
                            arguments = listOf(navArgument("testId") { type = NavType.StringType; defaultValue = "" })
                        ) { backStackEntry ->
                            val testId = backStackEntry.arguments?.getString("testId")?.let(::b64decode).orEmpty()
                            if (testId.isNotEmpty()) {
                                NativeTestScreen(
                                    viewModel = androidx.lifecycle.viewmodel.compose.viewModel(
                                        key = testId,
                                        factory = NativeTestViewModel.Factory(testId, container.offlineTestRepository)
                                    ),
                                    onFinished = { navController.popBackStack(Routes.OFFLINE_TESTS, inclusive = false) }
                                )
                            }
                        }

                        composable(
                            route = Routes.WEBVIEW,
                            arguments = listOf(
                                navArgument("path") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { backStackEntry ->
                            val path = backStackEntry.arguments?.getString("path")?.takeIf { it.isNotEmpty() }
                            WebViewFallbackScreen(
                                path = path,
                                cookieValue = container.cookieStore.getCookie(),
                                session = initialSession,
                                onLogout = logout,
                                // Back to the native screen underneath; at the
                                // root (staff's CMDS) there is none, so leave
                                // the app like any other root screen.
                                onClose = {
                                    if (navController.previousBackStackEntry != null) navController.popBackStack()
                                    else finish()
                                },
                                onOpenAnalytics = {
                                    navController.popBackStack()
                                    navController.navigate(Routes.ANALYTICS)
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}

// Staff (MANAGER/TEACHER/EDITOR/SALESPERSON) go to the WebView fallback and
// CMDS — native screens are student-only in this pass. Students go to the
// native course list.
private fun routeFor(session: UserSession): String =
    if (session.isStaff) "webview?path=${Uri.encode("/cmds")}" else Routes.COURSES
