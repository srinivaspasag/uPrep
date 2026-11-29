package `in`.uprep.app.ui.doubts

import androidx.lifecycle.ViewModel
import `in`.uprep.app.data.api.serverError
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import `in`.uprep.app.data.api.DoubtAnswer
import `in`.uprep.app.data.api.DoubtDetail
import `in`.uprep.app.data.api.LearnApi
import `in`.uprep.app.data.api.PostAnswerBody
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.MultipartBody
import java.io.File

data class DoubtDetailUiState(
    val doubt: DoubtDetail? = null,
    val answers: List<DoubtAnswer> = emptyList(),
    val aiPending: Boolean = false,
    val loading: Boolean = true,
    val error: String? = null,
    val sending: Boolean = false,
    val askingAira: Boolean = false,
    val aiStatus: String = "idle", // idle | thinking | failed
    val working: String? = null, // "Reading your photo…" / "Writing out what you said…"
    val notice: String? = null
)

class DoubtDetailViewModel(private val learnApi: LearnApi, private val doubtId: String) : ViewModel() {
    private val _state = MutableStateFlow(DoubtDetailUiState())
    val state: StateFlow<DoubtDetailUiState> = _state.asStateFlow()

    init { load() }

    private var poll: kotlinx.coroutines.Job? = null

    fun load(quiet: Boolean = false) {
        if (!quiet) _state.value = _state.value.copy(loading = true, error = null)
        viewModelScope.launch {
            try {
                val resp = learnApi.doubtDetail(doubtId)
                val body = resp.body()
                if (resp.isSuccessful && body?.doubt != null) {
                    _state.value = _state.value.copy(
                        doubt = body.doubt, answers = body.answers, aiPending = body.aiPending, loading = false,
                        aiStatus = body.aiStatus ?: "idle"
                    )
                    // Aira is still answering: look again in 3 s
                    poll?.cancel()
                    if (body.aiStatus == "thinking") poll = viewModelScope.launch { kotlinx.coroutines.delay(3000); load(quiet = true) }
                } else if (!quiet) {
                    _state.value = _state.value.copy(loading = false, error = body?.error ?: resp.serverError() ?: "Couldn't load this doubt")
                }
            } catch (e: Exception) {
                if (!quiet) _state.value = _state.value.copy(loading = false, error = "Couldn't reach the server")
            }
        }
    }

    // A photo as a follow-up: read into text and sent with the photo.
    fun sendPhoto(photo: MultipartBody.Part?, typed: String) {
        if (photo == null) return note("Couldn't open that photo")
        _state.value = _state.value.copy(working = "Reading your photo…", notice = null)
        viewModelScope.launch {
            try {
                val r = learnApi.extractFile(photo)
                val text = r.body()?.text
                if (!r.isSuccessful || text.isNullOrBlank()) {
                    note(r.body()?.error ?: r.serverError() ?: "Couldn't read that photo")
                    return@launch
                }
                val url = r.body()?.imageUrl
                _state.value = _state.value.copy(working = null)
                sendAnswer(listOf(typed.trim(), text, if (url != null) "![photo]($url)" else "").filter { it.isNotBlank() }.joinToString("\n\n"))
            } catch (e: Exception) {
                note("Couldn't reach the server")
            }
        }
    }

    fun transcribe(recording: File, onText: (String) -> Unit) {
        _state.value = _state.value.copy(working = "Writing out what you said…", notice = null)
        viewModelScope.launch {
            try {
                val r = learnApi.transcribe(audioPart(recording))
                val text = r.body()?.text
                if (r.isSuccessful && !text.isNullOrBlank()) {
                    _state.value = _state.value.copy(working = null)
                    onText(text)
                } else note(r.body()?.error ?: r.serverError() ?: "Couldn't understand the recording")
            } catch (e: Exception) {
                note("Couldn't reach the server")
            } finally {
                recording.delete()
            }
        }
    }

    fun note(msg: String) {
        _state.value = _state.value.copy(working = null, notice = msg)
    }

    fun sendAnswer(content: String) {
        if (content.isBlank()) return
        _state.value = _state.value.copy(sending = true)
        viewModelScope.launch {
            try {
                learnApi.postAnswer(doubtId, PostAnswerBody(content))
            } catch (_: Exception) {
                // Ignored — load() below re-syncs from the server either way.
            } finally {
                _state.value = _state.value.copy(sending = false)
                load(quiet = true)
            }
        }
    }

    fun askAira() {
        _state.value = _state.value.copy(askingAira = true)
        viewModelScope.launch {
            try {
                learnApi.askAira(doubtId)
            } catch (_: Exception) {
            } finally {
                _state.value = _state.value.copy(askingAira = false)
                load(quiet = true)
            }
        }
    }

    class Factory(private val learnApi: LearnApi, private val doubtId: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = DoubtDetailViewModel(learnApi, doubtId) as T
    }
}
