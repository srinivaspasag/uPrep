package `in`.uprep.app.ui.doubts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import `in`.uprep.app.data.api.DoubtAnswer
import `in`.uprep.app.ui.common.relativeTime

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DoubtDetailScreen(viewModel: DoubtDetailViewModel, onBack: () -> Unit) {
    val state by viewModel.state.collectAsState()
    var reply by remember { mutableStateOf("") }
    val context = LocalContext.current
    val busy = state.sending || state.working != null

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        state.doubt?.name ?: "Doubt",
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                },
                navigationIcon = { IconButton(onClick = onBack) { Text("←") } }
            )
        },
        bottomBar = {
            Column(Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) {
                (state.working ?: state.notice)?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = if (state.working != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error, modifier = Modifier.padding(start = 8.dp, bottom = 4.dp))
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    // follow-up by photo or voice
                    PhotoButton(enabled = !busy) { uri -> viewModel.sendPhoto(photoPart(context, uri), reply); reply = "" }
                    VoiceButton(
                        enabled = !busy,
                        onRecorded = { f -> viewModel.transcribe(f) { t -> reply = (reply.trim() + " " + t).trim() } },
                        onError = { viewModel.note(it) }
                    )
                    OutlinedTextField(
                        value = reply,
                        onValueChange = { reply = it },
                        modifier = Modifier.weight(1f),
                        placeholder = { Text("Ask Aira a follow-up…") }
                    )
                    Spacer(Modifier.width(6.dp))
                    Button(
                        enabled = reply.isNotBlank() && !busy,
                        onClick = { viewModel.sendAnswer(reply); reply = "" }
                    ) { Text("Send") }
                }
            }
        }
    ) { padding ->
        when {
            state.loading -> Box(Modifier.padding(padding).fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
            state.error != null -> Box(Modifier.padding(padding).fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(state.error ?: "")
            }
            else -> LazyColumn(
                modifier = Modifier.padding(padding).fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp)) {
                            Text(state.doubt?.name ?: "", style = MaterialTheme.typography.titleLarge)
                            if (!state.doubt?.content.isNullOrBlank()) {
                                Spacer(Modifier.height(4.dp))
                                TextWithPhotos(state.doubt?.content ?: "")
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(
                                "Asked ${relativeTime(state.doubt?.timeCreated ?: 0)}",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
                items(state.answers, key = { it.id }) { answer -> AnswerBubble(answer) }
                if (state.aiStatus == "thinking" || state.askingAira) {
                    item { Text("✨ Aira is thinking…", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                } else if (state.aiStatus == "failed") {
                    item {
                        Column {
                            Text("Aira couldn't answer just now.", style = MaterialTheme.typography.bodySmall)
                            TextButton(onClick = { viewModel.askAira() }) { Text("✨ Try again") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AnswerBubble(answer: DoubtAnswer) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = if (answer.isAi) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant
        )
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(if (answer.isAi) "✨ Aira" else if (answer.isMine) "You" else answer.userName, style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.height(4.dp))
            val steps = answer.steps
            if (!answer.isAi || steps == null || steps.size <= 1) TextWithPhotos(if (answer.isAi && steps?.size == 1) steps[0].body else answer.content)
            if (answer.isAi && answer.lowConfidence) {
                Text("⚠ Aira isn't fully sure about this — please check with your teacher.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 6.dp))
            }
            if (steps != null && steps.size > 1) steps.let { steps ->
                Spacer(Modifier.height(8.dp))
                steps.forEachIndexed { i, step ->
                    Column(Modifier.padding(top = 6.dp)) {
                        Text("Step ${i + 1}: ${plainAnswer(step.title)}", style = MaterialTheme.typography.labelMedium)
                        Text(plainAnswer(step.body), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(relativeTime(answer.timeCreated), style = MaterialTheme.typography.bodySmall)
        }
    }
}
