package `in`.uprep.app.data.api

import retrofit2.Response
import okhttp3.MultipartBody
import retrofit2.http.Multipart
import retrofit2.http.Part
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

// `own`: counts of just the institute's own content in this subject — set when
// it's listed under a Program flagged ownContent (e.g. Scholar Spectra's
// "Scholar Repeater"), which shows only the institute's content, never the
// master's (platform/web lib/enrollment.ts).
data class OwnCounts(val chapterCount: Int)
data class CourseSummary(val id: String, val name: String, val chapterCount: Int, val folderCount: Int, val own: OwnCounts? = null)
data class FolderInfo(val id: String, val name: String, val parentId: String?)
data class SubfolderInfo(val id: String, val name: String, val type: String)

// Which Program (e.g. "JEE XI") granted a set of courses — bug found live:
// a student assigned to a Program saw its courses (Physics, Chem, Math)
// with no indication of the Program itself anywhere in the app.
data class ProgramGroup(val id: String, val name: String, val courseIds: List<String>, val ownContent: Boolean? = null)

// type: VIDEO | DOCUMENT | TEST. url/embedUrl are relative paths for uploaded
// files (e.g. "/uploads/xxx.mp4") — must be prefixed with NetworkConfig.BASE_URL
// before use. embedUrl+provider are only set for YouTube/Vimeo videos added by
// URL (see platform/web/lib/video.ts) — those play via the WebView fallback,
// not ExoPlayer.
data class ContentItem(
    val id: String,
    val name: String,
    val type: String,
    val url: String?,
    val embedUrl: String?,
    val provider: String?
)

// One endpoint, two shapes depending on whether folderId was passed — course
// list fields are null on a folder-browse call and vice versa. Matches
// platform/web/app/api/learn/courses/route.ts exactly.
data class LearnCoursesResponse(
    val courses: List<CourseSummary>?,
    val staff: Boolean?,
    val programGroups: List<ProgramGroup>?,
    val folder: FolderInfo?,
    val courseRootId: String?,
    val subfolders: List<SubfolderInfo>?,
    val items: List<ContentItem>?,
    val error: String?
)

// GET /api/library?onlyLoose=1 — content an admin published straight to the
// student's Section (Programs → Content → Make Visible), not filed in a
// subject, so it never shows up in the subject/chapter browse. Same item
// shape as a folder browse.
data class LibraryResponse(val items: List<ContentItem>?, val error: String?)

// --- Doubts ("Ask Aira") — matches app/api/learn/doubts/**/route.ts exactly ---
data class DoubtSummary(
    val id: String,
    val name: String,
    val content: String,
    val subject: String?,
    val answerCount: Int,
    val state: String,
    val timeCreated: Long
)
data class DoubtsListResponse(val items: List<DoubtSummary> = emptyList(), val error: String? = null)

// --- Profile + change password — app/api/learn/profile and app/api/learn/password ---
data class StudentProfile(
    val id: String = "",
    val memberId: String = "",
    val firstName: String = "",
    val lastName: String = "",
    val email: String = "",
    val contactNumber: String = "",
    val profile: String = ""
)
data class ProfileResponse(val profile: StudentProfile? = null, val error: String? = null)
data class ChangePasswordBody(val oldPassword: String, val newPassword: String)
// Errors come back as 400 {"error": "..."} — read from errorBody().
data class ChangePasswordResponse(val ok: Boolean = false, val error: String? = null)

data class CreateDoubtBody(val name: String, val content: String, val subject: String? = null, val mode: String = "guided")
data class CreateDoubtResponse(val id: String?, val name: String?, val error: String? = null)

data class RelatedContentItem(
    val id: String, val type: String, val name: String,
    val url: String?, val embedUrl: String?, val provider: String?
)
data class DoubtDetail(
    val id: String, val name: String, val content: String, val userId: String?, val userName: String,
    val subject: String?, val upVotes: Int, val views: Int, val state: String, val timeCreated: Long
)
data class AnswerStep(val title: String, val body: String)
data class DoubtAnswer(
    val id: String, val content: String, val userId: String?, val userName: String,
    val timeCreated: Long, val isAi: Boolean, val steps: List<AnswerStep>?,
    val isMine: Boolean = false, val lowConfidence: Boolean = false
)
data class DoubtDetailResponse(
    val doubt: DoubtDetail? = null,
    val answers: List<DoubtAnswer> = emptyList(),
    val relatedContent: List<RelatedContentItem> = emptyList(),
    val aiPending: Boolean = false,
    // idle | thinking (answer on its way — check again shortly) | failed (offer Try again)
    val aiStatus: String? = null,
    val error: String? = null
)
// Ask Aira by photo / voice
data class ExtractFileResponse(val text: String? = null, val imageUrl: String? = null, val error: String? = null)
data class TranscribeResponse(val text: String? = null, val error: String? = null)

data class PostAnswerBody(val content: String)
data class PostAnswerResponse(val id: String?, val content: String?, val userName: String?, val timeCreated: Long?, val error: String? = null)

data class AiAnswerResponse(
    val id: String?, val content: String?, val steps: List<AnswerStep>?, val userName: String?,
    val timeCreated: Long?, val confidence: String?, val pending: Boolean?, val error: String? = null
)

// --- Analytics — matches app/api/learn/analytics/route.ts exactly ---
// Double, not Int: scores/percentages can be fractional (59.2) and Gson
// refuses to read those into an Int, which failed the whole screen.
data class TestResult(val entityId: String, val name: String, val score: Double, val totalMarks: Double, val attemptedAt: Long)
data class TrendPoint(val date: Long, val pct: Double)
data class SubjectAccuracy(val name: String, val accuracy: Int, val total: Int)
data class TypeAccuracy(val type: String, val accuracy: Int, val total: Int)
data class AnalyticsSummary(val testsAttempted: Int, val avgScore: Double, val accuracy: Int, val questionsAnswered: Int)
data class AnalyticsResponse(
    val results: List<TestResult> = emptyList(),
    val trend: List<TrendPoint> = emptyList(),
    val subjects: List<SubjectAccuracy> = emptyList(),
    val types: List<TypeAccuracy> = emptyList(),
    val summary: AnalyticsSummary? = null,
    val error: String? = null
)

// --- One test's report — matches GET /api/tests/{id}/report (platform/web
// lib/testReport.ts). Numbers are Double: scores and percentages can be
// fractional (e.g. 59.2), which Gson refuses to read into an Int.
data class ReportTestInfo(val id: String = "", val name: String = "", val totalMarks: Double = 0.0, val totalQuestions: Int = 0, val durationMin: Int = 0)
data class ReportTopper(val score: Double = 0.0, val attempted: Int = 0, val accuracy: Double = 0.0, val percent: Double = 0.0)
data class ReportOverall(
    val rank: Int = 0, val totalStudents: Int = 0, val score: Double = 0.0, val totalMarks: Double = 0.0,
    val percent: Double = 0.0, val timeSec: Long = 0, val attempts: Int = 0,
    val correct: Int = 0, val partial: Int = 0, val wrong: Int = 0, val left: Int = 0, val ungraded: Int = 0,
    val attempted: Int = 0, val accuracy: Double = 0.0, val classAvg: Double = 0.0, val topper: ReportTopper? = null
)
data class ReportSection(
    val name: String = "", val score: Double = 0.0, val totalMarks: Double = 0.0, val percent: Double = 0.0,
    val totalQuestions: Int = 0, val correct: Int = 0, val partial: Int = 0, val wrong: Int = 0, val left: Int = 0,
    val rank: Int = 0, val timeSec: Long = 0, val accuracy: Double = 0.0
)
data class ReportTopic(val section: String = "", val name: String = "", val score: Double = 0.0, val total: Int = 0, val correct: Int = 0, val wrong: Int = 0, val left: Int = 0)
data class ReportRankRow(val rank: Int = 0, val name: String = "", val memberId: String = "", val score: Double = 0.0, val percent: Double = 0.0, val isMe: Boolean = false)
data class ReportQuestion(
    val num: Int = 0, val id: String = "", val section: String = "", val topic: String = "", val type: String = "",
    val content: String = "", val options: List<String> = emptyList(), val chosen: List<String> = emptyList(),
    val correct: List<String> = emptyList(), val verdict: String = "", val marks: Double = 0.0, val timeSec: Long = 0,
    val solution: String = ""
)
data class TestReportResponse(
    val test: ReportTestInfo? = null,
    val overall: ReportOverall? = null,
    val sections: List<ReportSection> = emptyList(),
    val topics: List<ReportTopic> = emptyList(),
    val ranklist: List<ReportRankRow> = emptyList(),
    val questions: List<ReportQuestion> = emptyList(),
    val hidden: Boolean = false,
    val error: String? = null
)

// --- Recent Activity — matches app/api/learn/activity/route.ts exactly ---
data class ActivityFeedItem(val type: String, val title: String, val detail: String?, val at: Long)
data class ActivityResponse(val feed: List<ActivityFeedItem> = emptyList(), val error: String? = null)

interface LearnApi {
    @GET("/api/learn/profile")
    suspend fun myProfile(): Response<ProfileResponse>

    @POST("/api/learn/password")
    suspend fun changePassword(@Body body: ChangePasswordBody): Response<ChangePasswordResponse>

    @GET("/api/learn/courses")
    suspend fun myCourses(): Response<LearnCoursesResponse>

    @GET("/api/learn/courses")
    suspend fun browseFolder(
        @Query("folderId") folderId: String,
        // 1 = only the institute's own content (opened from an ownContent program's card)
        @Query("own") own: Int? = null
    ): Response<LearnCoursesResponse>

    @GET("/api/library")
    suspend fun sharedWithClass(@Query("onlyLoose") onlyLoose: Int = 1): Response<LibraryResponse>

    @GET("/api/learn/doubts")
    suspend fun myDoubts(@Query("state") state: String = ""): Response<DoubtsListResponse>

    @POST("/api/learn/doubts")
    suspend fun createDoubt(@Body body: CreateDoubtBody): Response<CreateDoubtResponse>

    @GET("/api/learn/doubts/{id}")
    suspend fun doubtDetail(@Path("id") id: String): Response<DoubtDetailResponse>

    @POST("/api/learn/doubts/{id}")
    suspend fun postAnswer(@Path("id") id: String, @Body body: PostAnswerBody): Response<PostAnswerResponse>

    @Multipart
    @POST("/api/learn/doubts/extract-file")
    suspend fun extractFile(@Part file: MultipartBody.Part): Response<ExtractFileResponse>

    @Multipart
    @POST("/api/learn/doubts/transcribe")
    suspend fun transcribe(@Part file: MultipartBody.Part): Response<TranscribeResponse>

    @POST("/api/learn/doubts/{id}/ai-answer")
    suspend fun askAira(@Path("id") id: String): Response<AiAnswerResponse>

    @GET("/api/learn/analytics")
    suspend fun analytics(): Response<AnalyticsResponse>

    @GET("/api/tests/{id}/report")
    suspend fun testReport(@Path("id") id: String): Response<TestReportResponse>

    @GET("/api/learn/activity")
    suspend fun activity(): Response<ActivityResponse>
}
