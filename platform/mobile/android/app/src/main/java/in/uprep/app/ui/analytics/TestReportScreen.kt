package `in`.uprep.app.ui.analytics

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import `in`.uprep.app.data.api.ReportQuestion
import `in`.uprep.app.data.api.ReportSection
import `in`.uprep.app.data.api.ReportTopic
import `in`.uprep.app.data.api.TestReportResponse
import `in`.uprep.app.data.net.NetworkConfig
import kotlin.math.roundToInt

// Test-wise analytics (legacy app's "ANALYTICS / RANKLIST / ANSWERS" screen).
private val Green = Color(0xFF16A34A)
private val Red = Color(0xFFDC2626)
private val Amber = Color(0xFFF59E0B)
private val Gray = Color(0xFF9CA3AF)
private val Panel = Color(0xFF1F2937)
private val PanelLight = Color(0xFF374151)
private val Accent = Color(0xFFFBBF24)
private val Blue = Color(0xFF2563EB)

private fun num(d: Double): String = if (d == d.roundToInt().toDouble()) d.roundToInt().toString() else String.format("%.1f", d)
private fun pct(d: Double): String = "${num(d)}%"
private fun mmss(sec: Long): String = "%02d:%02d".format(sec / 60, sec % 60)
private fun hm(sec: Long): String = if (sec >= 3600) "${sec / 3600}:%02d hrs".format((sec % 3600) / 60) else "${mmss(sec)} mins"

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TestReportScreen(viewModel: TestReportViewModel, title: String, onBack: () -> Unit) {
    val state by viewModel.state.collectAsState()
    var tab by remember { mutableIntStateOf(0) }
    val report = state.report

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(report?.test?.name ?: title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = { IconButton(onClick = onBack) { Text("←", color = Color.White, fontSize = 20.sp) } },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = Green,
                    titleContentColor = Color.White
                )
            )
        }
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            when {
                state.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                state.error != null || report == null -> Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(state.error ?: "No result", textAlign = TextAlign.Center)
                        TextButton(onClick = { viewModel.load() }) { Text("Try again") }
                    }
                }
                else -> {
                    TabRow(selectedTabIndex = tab, containerColor = Color.White, contentColor = Green) {
                        listOf("ANALYTICS", "RANKLIST", "ANSWERS").forEachIndexed { i, label ->
                            Tab(selected = tab == i, onClick = { tab = i }, text = { Text(label, fontWeight = FontWeight.SemiBold) })
                        }
                    }
                    when (tab) {
                        0 -> AnalyticsTab(report)
                        1 -> RanklistTab(report)
                        else -> AnswersTab(report)
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------------ Analytics

@Composable
private fun AnalyticsTab(r: TestReportResponse) {
    val o = r.overall ?: return
    val expanded = remember { mutableStateOf(setOf<String>()) }
    LazyColumn(Modifier.fillMaxSize().background(Color(0xFFF3F4F6))) {
        item { ScoreHeader(r) }
        item { QuestionsPanel(o.correct, o.partial, o.wrong, o.left, r.test?.totalQuestions ?: 0, o.accuracy) }
        item { Spacer(Modifier.height(8.dp)) }
        items(r.sections, key = { it.name }) { s ->
            val open = s.name in expanded.value
            SubjectCard(
                s = s,
                topics = r.topics.filter { it.section == s.name },
                open = open,
                onToggle = { expanded.value = if (open) expanded.value - s.name else expanded.value + s.name }
            )
        }
        item { Spacer(Modifier.height(16.dp)) }
    }
}

@Composable
private fun ScoreHeader(r: TestReportResponse) {
    val o = r.overall ?: return
    val speed = if (o.attempted > 0) o.timeSec.toDouble() / o.attempted else 0.0
    Column(Modifier.fillMaxWidth().background(Panel).padding(16.dp)) {
        Row(Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("SCORE", color = Gray, fontSize = 11.sp)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(num(o.score), color = Color(0xFF86EFAC), fontSize = 34.sp, fontWeight = FontWeight.Light)
                    Text("/${num(o.totalMarks)}", color = Gray, fontSize = 16.sp, modifier = Modifier.padding(bottom = 6.dp))
                }
            }
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("TIME TAKEN", color = Gray, fontSize = 11.sp)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(mmss(o.timeSec), color = Color(0xFF86EFAC), fontSize = 28.sp, fontWeight = FontWeight.Light)
                    Text(" mins", color = Gray, fontSize = 13.sp, modifier = Modifier.padding(bottom = 5.dp))
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                PieRing(fraction = (o.percent / 100.0).toFloat(), color = Accent, track = PanelLight, size = 110, stroke = 0f)
                Text(pct(o.percent), color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            }
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Rank", color = Gray, fontSize = 12.sp)
                Text("${o.rank}/${o.totalStudents}", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))
                Text("Avg Speed", color = Gray, fontSize = 12.sp)
                Text(num(Math.round(speed * 10) / 10.0), color = Color.White, fontSize = 24.sp)
                Text("secs/question", color = Gray, fontSize = 11.sp)
            }
        }
    }
}

@Composable
private fun QuestionsPanel(correct: Int, partial: Int, wrong: Int, left: Int, total: Int, accuracy: Double) {
    Row(Modifier.fillMaxWidth().background(PanelLight)) {
        Column(Modifier.weight(1f).padding(12.dp)) {
            Text("QUESTIONS", color = Color.White, fontSize = 11.sp)
            Spacer(Modifier.height(6.dp))
            Legend("$correct CORRECT", Green)
            Legend("$partial PARTIAL", Amber)
            Legend("$wrong INCORRECT", Red)
            Legend("$left LEFT", Gray)
        }
        Box(Modifier.weight(1f).padding(12.dp), contentAlignment = Alignment.Center) {
            val all = (correct + partial + wrong + left).coerceAtLeast(1).toFloat()
            SegmentRing(
                parts = listOf(correct / all to Green, partial / all to Amber, wrong / all to Red, left / all to Gray),
                size = 100
            )
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("$total", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
                Text("QUESTIONS", color = Gray, fontSize = 9.sp)
            }
        }
        Column(Modifier.weight(0.8f).background(Color(0xFF4B5563)).padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("ACCURACY", color = Color.White, fontSize = 11.sp)
            Text(pct(accuracy), color = Color.White, fontSize = 20.sp, modifier = Modifier.padding(top = 6.dp))
        }
    }
}

@Composable
private fun Legend(text: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 3.dp)) {
        Box(Modifier.width(4.dp).height(14.dp).background(color))
        Text(" $text", color = Color(0xFFE5E7EB), fontSize = 11.sp)
    }
}

@Composable
private fun SubjectCard(s: ReportSection, topics: List<ReportTopic>, open: Boolean, onToggle: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp),
        shape = RoundedCornerShape(6.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White)
    ) {
        Column(Modifier.clickable(onClick = onToggle).padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(s.name.uppercase(), color = Color(0xFFB91C1C), fontWeight = FontWeight.Medium)
                    Text(
                        if (open) "MARKS: ${num(s.score)}   TIME TAKEN: ${hm(s.timeSec)}"
                        else "MARKS: ${num(s.score)}   PERCENTAGE: ${pct(s.percent)}",
                        fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF374151)
                    )
                }
                Text(if (open) "▲" else "▼", color = Gray)
            }
            if (open) {
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(contentAlignment = Alignment.Center) {
                        PieRing(fraction = (s.percent / 100.0).toFloat(), color = Amber, track = Color(0xFFE5E7EB), size = 54, stroke = 5f)
                        Text(pct(s.percent), fontSize = 10.sp, color = Color(0xFF374151))
                    }
                    Text("  PERCENTAGE", fontSize = 11.sp, color = Color(0xFF4B5563))
                    Spacer(Modifier.width(16.dp))
                    Box(
                        Modifier.size(width = 64.dp, height = 54.dp)
                            .background(if (s.accuracy >= 90) Green else Accent),
                        contentAlignment = Alignment.Center
                    ) { Text(pct(s.accuracy), fontSize = 11.sp, color = Color.Black) }
                    Text("  ACCURACY", fontSize = 11.sp, color = Color(0xFF4B5563))
                }
                Spacer(Modifier.height(12.dp))
                Row(Modifier.fillMaxWidth().background(Color(0xFFF3F4F6)).padding(horizontal = 8.dp, vertical = 6.dp)) {
                    Text("TOPIC", Modifier.weight(1f), fontSize = 10.sp, color = Gray)
                    Text("MARKS", Modifier.width(56.dp), fontSize = 10.sp, color = Gray, textAlign = TextAlign.End)
                    Text("QUESTIONS", Modifier.width(72.dp), fontSize = 10.sp, color = Gray, textAlign = TextAlign.End)
                }
                if (topics.all { it.name == "Other" }) {
                    Text(
                        "Questions in this subject aren't tagged to chapters yet.",
                        fontSize = 12.sp, color = Gray, modifier = Modifier.padding(8.dp)
                    )
                } else {
                    topics.forEach { t ->
                        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp)) {
                            Text(if (t.name == "Other") "Not tagged" else t.name, Modifier.weight(1f), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            Text(num(t.score), Modifier.width(56.dp), fontSize = 13.sp, textAlign = TextAlign.End)
                            Text("${t.total}", Modifier.width(72.dp), fontSize = 13.sp, textAlign = TextAlign.End)
                        }
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------------ Ranklist

@Composable
private fun RanklistTab(r: TestReportResponse) {
    val o = r.overall
    LazyColumn(Modifier.fillMaxSize().background(Color(0xFFF3F4F6)), contentPadding = PaddingValues(10.dp)) {
        if (o != null) item {
            Card(Modifier.fillMaxWidth().padding(bottom = 10.dp), colors = CardDefaults.cardColors(containerColor = Panel)) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Your rank", color = Gray, fontSize = 12.sp)
                        Text("${o.rank} of ${o.totalStudents}", color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.SemiBold)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text("Class average", color = Gray, fontSize = 12.sp)
                        Text(num(o.classAvg), color = Color.White, fontSize = 18.sp)
                    }
                }
            }
        }
        items(r.ranklist, key = { "${it.rank}-${it.name}-${it.isMe}" }) { row ->
            Row(
                Modifier.fillMaxWidth().padding(vertical = 3.dp).clip(RoundedCornerShape(6.dp))
                    .background(if (row.isMe) Color(0xFFDCFCE7) else Color.White)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    Modifier.size(30.dp).clip(CircleShape)
                        .background(if (row.rank <= 3) Accent else Color(0xFFE5E7EB)),
                    contentAlignment = Alignment.Center
                ) { Text("${row.rank}", fontWeight = FontWeight.Bold, fontSize = 13.sp) }
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(if (row.isMe) "${row.name} (You)" else row.name, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (row.memberId.isNotEmpty()) Text(row.memberId, fontSize = 11.sp, color = Gray)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(num(row.score), fontWeight = FontWeight.SemiBold)
                    Text(pct(row.percent), fontSize = 11.sp, color = Gray)
                }
            }
        }
    }
}

// ------------------------------------------------------------------ Answers

private fun verdictColor(v: String) = when (v) {
    "CORRECT" -> Green
    "INCORRECT" -> Red
    "PARTIAL" -> Amber
    "UNGRADED" -> Gray
    else -> Color.White
}

private fun answerText(q: ReportQuestion, values: List<String>): String {
    if (values.isEmpty()) return "—"
    if (q.type == "NUMERIC" || q.options.isEmpty()) return values.joinToString(" or ")
    return values.joinToString(", ") { v -> v.toIntOrNull()?.let { "(${'a' + it})" } ?: v }
}

@Composable
private fun AnswersTab(r: TestReportResponse) {
    var picked by remember { mutableStateOf<Int?>(null) }
    val bySection = r.questions.groupBy { it.section }
    LazyColumn(Modifier.fillMaxSize().background(Color(0xFFF3F4F6)), contentPadding = PaddingValues(12.dp)) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(bottom = 8.dp)) {
                listOf("Correct" to Green, "Incorrect" to Red, "Left" to Color.White, "Partial" to Amber).forEach { (l, c) ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(12.dp).background(c).border(1.dp, Color(0xFFD1D5DB)))
                        Text(" $l", fontSize = 11.sp)
                    }
                }
            }
        }
        bySection.forEach { (section, qs) ->
            item(key = "h-$section") {
                Text(section, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 10.dp, bottom = 6.dp))
            }
            items(qs.chunked(6), key = { row -> "r-$section-${row.first().num}" }) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(bottom = 6.dp)) {
                    row.forEach { q ->
                        Box(
                            Modifier.size(46.dp).clip(RoundedCornerShape(6.dp))
                                .background(verdictColor(q.verdict))
                                .border(if (picked == q.num) 2.dp else 1.dp, if (picked == q.num) Blue else Color(0xFFD1D5DB), RoundedCornerShape(6.dp))
                                .clickable { picked = if (picked == q.num) null else q.num },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                "Q${q.num}", fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                                color = if (q.verdict == "UNANSWERED") Color(0xFF374151) else Color.White
                            )
                        }
                    }
                }
            }
            val sel = qs.firstOrNull { it.num == picked }
            if (sel != null) item(key = "q-${sel.num}") { QuestionCard(sel) }
        }
    }
}

private val IMG = Regex("!\\[[^\\]]*]\\((/uploads/[^)\\s]+)\\)")

@Composable
private fun RichText(text: String) {
    // Picture-only content (Bulk Import cuts questions as pictures) or text.
    val pics = IMG.findAll(text).map { it.groupValues[1] }.toList()
    val plain = IMG.replace(text, "").trim()
    if (plain.isNotEmpty()) Text(plain, fontSize = 14.sp)
    pics.forEach { p ->
        AsyncImage(
            model = NetworkConfig.BASE_URL + p,
            contentDescription = null,
            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
        )
    }
}

@Composable
private fun QuestionCard(q: ReportQuestion) {
    Card(Modifier.fillMaxWidth().padding(vertical = 6.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Q${q.num}", fontWeight = FontWeight.Bold, color = Blue)
                Spacer(Modifier.weight(1f))
                Text(
                    when (q.verdict) {
                        "CORRECT" -> "Correct"
                        "INCORRECT" -> "Incorrect"
                        "PARTIAL" -> "Partially correct"
                        "UNGRADED" -> "Pending review"
                        else -> "Left"
                    },
                    color = if (q.verdict == "UNANSWERED") Gray else verdictColor(q.verdict), fontWeight = FontWeight.SemiBold, fontSize = 12.sp
                )
            }
            Spacer(Modifier.height(6.dp))
            RichText(q.content)
            q.options.forEachIndexed { i, opt ->
                val right = q.correct.contains("$i")
                val mine = q.chosen.contains("$i")
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 2.dp).clip(RoundedCornerShape(4.dp))
                        .background(if (right) Color(0xFFDCFCE7) else if (mine) Color(0xFFFEE2E2) else Color.Transparent)
                        .padding(6.dp)
                ) {
                    Text("(${'a' + i}) ", color = Gray, fontSize = 13.sp)
                    Column(Modifier.weight(1f)) { RichText(opt) }
                }
            }
            Spacer(Modifier.height(8.dp))
            Text("Your answer: ${answerText(q, q.chosen)}   ·   Correct: ${answerText(q, q.correct)}", fontSize = 12.sp, color = Color(0xFF374151))
            Text("Time taken: ${mmss(q.timeSec)} mins   ·   Marks: ${num(q.marks)}", fontSize = 12.sp, color = Gray)
            if (q.solution.isNotBlank()) {
                Spacer(Modifier.height(8.dp))
                Text("Solution", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                RichText(q.solution)
            }
        }
    }
}

// ------------------------------------------------------------------ rings

@Composable
private fun PieRing(fraction: Float, color: Color, track: Color, size: Int, stroke: Float) {
    Canvas(Modifier.size(size.dp)) {
        val f = fraction.coerceIn(0f, 1f)
        if (stroke == 0f) {
            drawCircle(track)
            drawArc(color, startAngle = -90f, sweepAngle = 360f * f, useCenter = true)
        } else {
            val w = stroke.dp.toPx()
            val inset = w / 2
            val arcSize = Size(this.size.width - w, this.size.height - w)
            drawArc(track, -90f, 360f, useCenter = false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(w))
            drawArc(color, -90f, 360f * f, useCenter = false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(w, cap = StrokeCap.Round))
        }
    }
}

@Composable
private fun SegmentRing(parts: List<Pair<Float, Color>>, size: Int) {
    Canvas(Modifier.size(size.dp)) {
        val w = 9.dp.toPx()
        val inset = w / 2
        val arcSize = Size(this.size.width - w, this.size.height - w)
        var start = -90f
        parts.forEach { (f, c) ->
            if (f > 0f) {
                val sweep = 360f * f
                drawArc(c, start, (sweep - 2f).coerceAtLeast(0.5f), useCenter = false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(w))
                start += sweep
            }
        }
    }
}
