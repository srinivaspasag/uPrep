package `in`.uprep.app.ui.doubts

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import `in`.uprep.app.data.net.NetworkConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.io.File

// Ask Aira by photo or voice: pick / take a photo, or record a question;
// the server reads it (photo → question text, voice → text).

private fun airaDir(context: Context) = File(context.cacheDir, "aira").apply { mkdirs() }

/** A photo as a 1600px JPEG upload part (phone photos are often 4000px / several MB). */
fun photoPart(context: Context, uri: Uri): MultipartBody.Part? = runCatching {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1600) sample *= 2
    val bmp = context.contentResolver.openInputStream(uri)?.use {
        BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
    } ?: return null
    val f = minOf(1f, 1600f / maxOf(bmp.width, bmp.height))
    val scaled = if (f < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * f).toInt(), (bmp.height * f).toInt(), true) else bmp
    val out = ByteArrayOutputStream()
    scaled.compress(Bitmap.CompressFormat.JPEG, 85, out)
    MultipartBody.Part.createFormData("file", "photo.jpg", out.toByteArray().toRequestBody("image/jpeg".toMediaType()))
}.getOrNull()

fun audioPart(file: File): MultipartBody.Part =
    MultipartBody.Part.createFormData("file", "voice.m4a", file.asRequestBody("audio/mp4".toMediaType()))

/** "📷" button: Take photo / Choose from gallery. */
@Composable
fun PhotoButton(enabled: Boolean, onPicked: (Uri) -> Unit) {
    val context = LocalContext.current
    var menu by remember { mutableStateOf(false) }
    var cameraUri by remember { mutableStateOf<Uri?>(null) }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> uri?.let(onPicked) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> if (ok) cameraUri?.let(onPicked) }
    Column {
        TextButton(onClick = { menu = true }, enabled = enabled) { Text("📷") }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(text = { Text("Take a photo") }, onClick = {
                menu = false
                val file = File(airaDir(context), "photo-${System.currentTimeMillis()}.jpg")
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                cameraUri = uri
                runCatching { camera.launch(uri) }
            })
            DropdownMenuItem(text = { Text("Choose from gallery") }, onClick = {
                menu = false
                gallery.launch("image/*")
            })
        }
    }
}

/** "🎤" button: tap to record, tap again to stop; hands back the recording. */
@Composable
fun VoiceButton(enabled: Boolean, onRecorded: (File) -> Unit, onError: (String) -> Unit) {
    val context = LocalContext.current
    var recorder by remember { mutableStateOf<MediaRecorder?>(null) }
    var file by remember { mutableStateOf<File?>(null) }
    var startedAt by remember { mutableStateOf(0L) }

    fun start() {
        val f = File(airaDir(context), "voice-${System.currentTimeMillis()}.m4a")
        val r = (if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder())
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioSamplingRate(16000)
            r.setAudioEncodingBitRate(32000)
            r.setMaxDuration(120_000)
            r.setOutputFile(f.absolutePath)
            r.prepare()
            r.start()
            recorder = r
            file = f
            startedAt = System.currentTimeMillis()
        } catch (e: Exception) {
            r.release()
            onError("Couldn't start the microphone")
        }
    }
    fun stop() {
        val r = recorder ?: return
        recorder = null
        val ok = runCatching { r.stop() }.isSuccess
        r.release()
        val f = file
        if (!ok || f == null || System.currentTimeMillis() - startedAt < 800) onError("That was too short — hold on and speak your question")
        else onRecorded(f)
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) start() else onError("Please allow the microphone to ask by voice")
    }
    DisposableEffect(Unit) { onDispose { recorder?.let { runCatching { it.stop() }; it.release() } } }

    TextButton(
        enabled = enabled || recorder != null,
        onClick = {
            when {
                recorder != null -> stop()
                ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> start()
                else -> permission.launch(Manifest.permission.RECORD_AUDIO)
            }
        }
    ) { Text(if (recorder != null) "⏹ Stop" else "🎤") }
}

private val PIC = Regex("!\\[[^\\]]*]\\((/uploads/[A-Za-z0-9._-]+)\\)")

/** Aira's markdown/LaTeX as readable plain text: "**bold**" → bold text, "$x^2$" → x^2. */
fun plainAnswer(s: String): String =
    s.replace(Regex("\\$+([^$]*)\\$+"), "$1")
        .replace(Regex("\\*\\*([^*]+)\\*\\*"), "$1")
        .replace(Regex("(?m)^#{1,6}\\s+"), "")
        .replace("\\times", "×").replace("\\cdot", "·").replace("\\rightarrow", "→").replace("\\to", "→")
        .trim()

/** Text with photos: "…![photo](/uploads/x.jpg)…" → text and the pictures. */
@Composable
fun TextWithPhotos(content: String, color: androidx.compose.ui.graphics.Color = MaterialTheme.colorScheme.onSurface, math: Boolean = false) {
    // math = Aira's answers: formulas typeset natively (AiMathText); everything else stays plain text
    if (math) {
        val aiText = PIC.replace(content, "").trim()
        if (aiText.isNotEmpty()) AiMathText(aiText, color = color)
    } else {
        val text = plainAnswer(PIC.replace(content, ""))
        if (text.isNotEmpty()) Text(text, color = color)
    }
    PIC.findAll(content).forEach { m ->
        AsyncImage(
            model = NetworkConfig.BASE_URL + m.groupValues[1],
            contentDescription = "photo",
            contentScale = ContentScale.FillWidth,
            modifier = Modifier.padding(top = 6.dp).fillMaxWidth().heightIn(max = 320.dp).clip(RoundedCornerShape(8.dp))
        )
    }
}
