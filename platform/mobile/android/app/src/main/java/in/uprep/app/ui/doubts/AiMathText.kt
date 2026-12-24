package `in`.uprep.app.ui.doubts

import android.widget.TextView
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.noties.markwon.Markwon
import io.noties.markwon.ext.latex.JLatexMathPlugin
import io.noties.markwon.ext.tables.TablePlugin
import io.noties.markwon.inlineparser.MarkwonInlineParserPlugin

/**
 * Aira's answer drawn natively: **bold**, lists, tables and — the point of this file —
 * formulas ($...$, $$...$$, \(...\), \[...\]) typeset like on the website (fractions,
 * roots, powers, subscripts, Greek letters). No WebView: Markwon + JLaTeXMath draw it
 * inside an ordinary TextView.
 */
@Composable
fun AiMathText(text: String, modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.onSurface, sizeSp: Float = 14f) {
    val context = LocalContext.current
    val sizePx = with(LocalDensity.current) { sizeSp.sp.toPx() }
    val markwon = remember(context, sizePx) {
        Markwon.builder(context)
            .usePlugin(MarkwonInlineParserPlugin.create())
            .usePlugin(JLatexMathPlugin.create(sizePx) { it.inlinesEnabled(true) })
            .usePlugin(TablePlugin.create(context))
            .build()
    }
    val md = remember(text) { prepareLatex(text) }
    AndroidView(
        modifier = modifier,
        factory = { ctx -> TextView(ctx).apply { textSize = sizeSp; setLineSpacing(0f, 1.15f) } },
        update = { tv ->
            tv.setTextColor(color.toArgb())
            markwon.setMarkdown(tv, md)
        }
    )
}

/** Turns the AI's text into what Markwon + JLaTeXMath understand. Pure text work, safe on any input. */
internal fun prepareLatex(src: String): String {
    var s = src
    // a doubled backslash typed by the AI: 1\\,\\Omega -> 1\,\Omega
    s = s.replace(Regex("\\\\\\\\(?=[a-zA-Z,;:!])"), "\\\\")
    // HTML the model sometimes writes
    s = s.replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "  \n")
        .replace(Regex("</?(?:b|strong)>", RegexOption.IGNORE_CASE), "**")
        .replace(Regex("</?(?:i|em)>", RegexOption.IGNORE_CASE), "*")
        .replace(Regex("</?code>", RegexOption.IGNORE_CASE), "`")
        .replace(Regex("<sub>([^<]*)</sub>", RegexOption.IGNORE_CASE)) { toScript(it.groupValues[1], SUB_DIGITS, "_") }
        .replace(Regex("<sup>([^<]*)</sup>", RegexOption.IGNORE_CASE)) { toScript(it.groupValues[1], SUP_DIGITS, "^") }
        .replace(Regex("</?(?:u|p|ul|ol|li|span|div)[^>]*>", RegexOption.IGNORE_CASE), "")
    // formulas written with no $ at all (R = 1 + \frac{1}{2}, 1\,\Omega): wrap each LaTeX piece on lines that have no $
    s = s.split("\n").joinToString("\n") { wrapBare(it) }
    // \( \) and \[ \] -> $ $ and $$ $$
    s = s.replace(Regex("\\\\\\(([\\s\\S]+?)\\\\\\)")) { "\$${it.groupValues[1]}\$" }
        .replace(Regex("\\\\\\[([\\s\\S]+?)\\\\\\]")) { "\n\n\$\$${it.groupValues[1].trim()}\$\$\n\n" }
    // chemical equations: \ce{2H2 + O2 -> 2H2O}
    s = s.replace(Regex("\\\\ce\\{([^{}]*)\\}")) { chemToLatex(it.groupValues[1]) }
    // commands JLaTeXMath does not know, mapped to ones it does
    s = s.replace("\\dfrac", "\\frac").replace("\\tfrac", "\\frac")
        .replace("\\operatorname", "\\mathrm").replace("\\implies", "\\Rightarrow").replace("\\iff", "\\Leftrightarrow")
        .replace("\\varnothing", "\\emptyset").replace("\\degree", "^{\\circ}").replace("\\textsuperscript", "^")
        .replace("\\displaystyle", "").replace("\\limits", "")
    // Markwon draws inline formulas only as $$...$$ on one line; the AI mostly writes $...$.
    // Multi-line display blocks ($$ on their own lines) are set aside while converting.
    val blocks = ArrayList<String>()
    s = s.replace(Regex("\\$\\$([\\s\\S]+?)\\$\\$")) {
        if (it.groupValues[1].contains('\n')) { blocks.add("\n\n\$\$\n" + it.groupValues[1].trim() + "\n\$\$\n\n"); "\u0000B${blocks.size - 1}\u0000" } else it.value
    }
    s = s.replace(Regex("(?<![\\\\$])\\$([^$\\n]+?)(?<!\\\\)\\$(?!\\$)")) { "\$\$" + it.groupValues[1].trim() + "\$\$" }
    blocks.forEachIndexed { i, b -> s = s.replace("\u0000B$i\u0000", b) }
    // the formula font has no capital Omega: print it as ordinary text right after the formula
    s = s.replace(Regex("\\$\\$([^$\\n]*?)(?:\\\\[,; ])*\\\\Omega\\s*\\$\\$")) {
        val before = it.groupValues[1].trimEnd()
        if (before.isEmpty()) "Ω" else "\$\$" + before + "\$\$ Ω"
    }
    s = s.replace("\\Omega", "\\text{Ω}").replace("\\ ", "\\,")
    // a lone $ left by a cut-off formula must not swallow the rest of the answer
    val dollars = Regex("(?<!\\\\)\\$").findAll(s).count()
    if (dollars % 2 == 1) s = s.replaceFirst(Regex("(?s)(.*)(?<!\\\\)\\$"), "$1")
    return s
}

private const val SUB_DIGITS = "₀₁₂₃₄₅₆₇₈₉₊₋"
private const val SUP_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻"

private fun toScript(x: String, digits: String, fallback: String): String =
    if (x.isNotEmpty() && x.all { it in "0123456789+-" })
        x.map { c -> when (c) { '+' -> digits[10]; '-' -> digits[11]; else -> digits[c - '0'] } }.joinToString("")
    else "$fallback$x"

/** 2H2 + O2 -> 2H2O  =>  2\mathrm{H}_{2} + \mathrm{O}_{2} \rightarrow 2\mathrm{H}_{2}\mathrm{O} */
private fun chemToLatex(c: String): String {
    var t = c.replace("<=>", " \\rightleftharpoons ").replace("->", " \\rightarrow ").replace("<-", " \\leftarrow ")
    t = t.replace(Regex("([A-Z][a-z]?)(\\d*)")) {
        val sub = it.groupValues[2]
        "\\mathrm{" + it.groupValues[1] + "}" + (if (sub.isNotEmpty()) "_{$sub}" else "")
    }
    t = t.replace(Regex("\\^\\{?([0-9]*[+-])\\}?")) { "^{" + it.groupValues[1] + "}" }
    return t
}

private val BARE = Regex("\\\\frac\\{[^{}]*\\}\\{[^{}]*\\}|\\\\sqrt\\{[^{}]*\\}|\\\\[a-zA-Z]+(?:\\{[^{}]*\\})?(?:[_^]\\{[^{}]*\\}|[_^][A-Za-z0-9])?")

private fun wrapBare(line: String): String {
    if (line.contains('$') || !line.contains('\\')) return line
    // \, \; \! are spacing in LaTeX; outside a formula they just become a space
    val spaced = line.replace(Regex("\\\\[,;:!]"), " ")
    return spaced.replace(BARE) { "\$\$" + it.value + "\$\$" }
}
