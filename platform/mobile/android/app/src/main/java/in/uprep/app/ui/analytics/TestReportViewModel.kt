package `in`.uprep.app.ui.analytics

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import `in`.uprep.app.data.api.LearnApi
import `in`.uprep.app.data.api.TestReportResponse
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class TestReportUiState(
    val report: TestReportResponse? = null,
    val loading: Boolean = true,
    val error: String? = null
)

// One test's report (GET /api/tests/{id}/report): the same numbers the website
// shows — score, rank, time, subject and topic breakdown, rank list, answers.
class TestReportViewModel(private val learnApi: LearnApi, private val testId: String) : ViewModel() {
    private val _state = MutableStateFlow(TestReportUiState())
    val state: StateFlow<TestReportUiState> = _state.asStateFlow()

    init { load() }

    fun load() {
        _state.value = _state.value.copy(loading = true, error = null)
        viewModelScope.launch {
            try {
                val resp = learnApi.testReport(testId)
                val body = resp.body()
                _state.value = when {
                    !resp.isSuccessful || body == null ->
                        _state.value.copy(loading = false, error = "Couldn't load this test's report")
                    body.hidden ->
                        _state.value.copy(loading = false, error = "Results for this test will be shown later")
                    body.error != null || body.overall == null ->
                        _state.value.copy(loading = false, error = body.error ?: "No result for this test yet")
                    else -> _state.value.copy(report = body, loading = false)
                }
            } catch (e: Exception) {
                _state.value = _state.value.copy(loading = false, error = "Couldn't reach the server")
            }
        }
    }

    class Factory(private val learnApi: LearnApi, private val testId: String) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = TestReportViewModel(learnApi, testId) as T
    }
}
