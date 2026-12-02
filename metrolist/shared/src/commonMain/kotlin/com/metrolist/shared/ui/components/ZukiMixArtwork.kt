package com.metrolist.shared.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.ContentScale
import com.metrolist.shared.generated.resources.Res
import com.metrolist.shared.generated.resources.zukimix_profile_background
import com.metrolist.shared.generated.resources.zukimix_profile_foreground
import com.metrolist.shared.generated.resources.zukimix_vinyl
import org.jetbrains.compose.resources.painterResource

@Composable
fun rememberZukiMixProfilePainter(): Painter {
    val background = painterResource(Res.drawable.zukimix_profile_background)
    val foreground = painterResource(Res.drawable.zukimix_profile_foreground)
    return remember(background, foreground) { ZukiMixLayeredPainter(background, foreground) }
}

@Composable
fun rememberZukiMixArtworkPainter(): Painter {
    val background = painterResource(Res.drawable.zukimix_vinyl)
    val foreground = painterResource(Res.drawable.zukimix_profile_foreground)
    return remember(background, foreground) { ZukiMixLayeredPainter(background, foreground) }
}

@Composable
fun ZukiMixAvatar(
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
) {
    Image(
        painter = rememberZukiMixProfilePainter(),
        contentDescription = contentDescription,
        modifier = modifier,
        contentScale = ContentScale.Crop,
    )
}

@Composable
fun ZukiMixProfileBackdrop(modifier: Modifier = Modifier) {
    val surface = MaterialTheme.colorScheme.surfaceContainer
    Box(modifier) {
        Image(
            painter = painterResource(Res.drawable.zukimix_vinyl),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(listOf(surface.copy(alpha = 0.94f), surface.copy(alpha = 0.65f))),
            ),
        )
    }
}

private class ZukiMixLayeredPainter(
    private val background: Painter,
    private val foreground: Painter,
) : Painter() {
    override val intrinsicSize: Size = foreground.intrinsicSize

    override fun DrawScope.onDraw() {
        val scale = maxOf(size.width / background.intrinsicSize.width, size.height / background.intrinsicSize.height)
        val backgroundSize = background.intrinsicSize * scale
        clipRect {
            translate((size.width - backgroundSize.width) / 2f, (size.height - backgroundSize.height) / 2f) {
                with(background) { draw(backgroundSize) }
            }
            with(foreground) { draw(size) }
        }
    }
}
