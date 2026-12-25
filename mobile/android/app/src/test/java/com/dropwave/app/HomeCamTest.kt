package com.dropwave.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNull
import org.junit.Test

class HomeCamTest {
    @Test fun names() {
        assertEquals(1735123456789L to 118000L, HomeCam.parse(HomeCam.clipName(1735123456789L, 118000L)))
        for (n in listOf("1735123456789.part", "a.mp4", "../1735123456789_1.mp4", "1735123456789_1.mp4.part")) assertNull(HomeCam.parse(n))
    }
    @Test fun oldestGoFirst() {
        assertEquals(0, HomeCam.overflow(listOf(10, 10, 10), 30))
        assertEquals(1, HomeCam.overflow(listOf(10, 10, 10), 29))
        assertEquals(3, HomeCam.overflow(listOf(10, 10, 10), 0))
    }
    @Test fun heatRestsAndComesBackLate() {
        assertEquals(0, HomeCam.heat(0, 35f, 0)); assertEquals(1, HomeCam.heat(0, 43f, 0)); assertEquals(1, HomeCam.heat(1, 41.5f, 0)); assertEquals(0, HomeCam.heat(1, 40f, 0))
        assertEquals(2, HomeCam.heat(1, 49f, 0)); assertEquals(2, HomeCam.heat(2, 45f, 0)); assertEquals(1, HomeCam.heat(2, 43f, 0)); assertEquals(2, HomeCam.heat(0, 30f, 4))
    }
    @Test fun upright() {
        assertEquals(90, HomeCam.turn(90, 0, false)); assertEquals(180, HomeCam.turn(90, 90, false)); assertEquals(0, HomeCam.turn(90, 270, false))
        assertEquals(270, HomeCam.turn(270, 0, true)); assertEquals(180, HomeCam.turn(270, 90, true))
    }

    @Test fun aimStaysInside() {
        assertEquals(CamAim(1f, .5f, .5f), Framing.fit(CamAim(.2f, 9f, -4f))); assertEquals(CamAim(4f, .125f, .875f), Framing.fit(CamAim(4f, 0f, 1f)))
        assertEquals(8f, Framing.fit(CamAim(99f, .5f, .5f)).z); assertEquals(CamAim(1f, .5f, .5f), Framing.fit(CamAim(Float.NaN, Float.NaN, .5f)))
    }
    @Test fun uprightToSensor() { // the upper left corner as seen, on a sensor that lies on its side
        assertEquals(0f to 0f, Framing.sensor(0f, 0f, 0)); assertEquals(0f to 1f, Framing.sensor(0f, 0f, 90)); assertEquals(1f to 1f, Framing.sensor(0f, 0f, 180)); assertEquals(1f to 0f, Framing.sensor(0f, 0f, 270))
    }
    @Test fun followsPeople() {
        val far = CamBox(.7f, .4f, .76f, .6f); val a = Framing.follow(CamAim(), listOf(far))
        assertEquals(3.1f, a.z, .01f); assertTrue(a.x in .7f..(.76f) && a.y in .45f..(.55f))
        assertEquals("a small move leaves the picture calm", a, Framing.follow(a, listOf(CamBox(.71f, .4f, .77f, .6f))))
        assertTrue("a large one doesn't", Framing.follow(a, listOf(CamBox(.4f, .4f, .46f, .6f))).x < .5f)
        val two = Framing.follow(CamAim(), listOf(far, CamBox(.1f, .4f, .16f, .6f))); assertTrue("both stay in", two.x - .5f / two.z <= .1f && two.x + .5f / two.z >= .76f)
        assertEquals("somebody close: the whole room", 1f, Framing.follow(CamAim(), listOf(CamBox(.1f, 0f, .9f, 1f))).z)
        var v = CamAim(); repeat(60) { v = Framing.step(v, a, .066f, .75f) }; assertEquals(a.z, v.z, .05f); assertEquals(a.x, v.x, .01f)
    }

    @Test fun asksForLessWhenTheEncoderMakesMore() {
        assertEquals(1_200_000, HomeCam.askFor(1_200_000, 1_200_000, 1_250_000))
        // An encoder that always makes twice as much settles in a few steps; one with a floor stops at a sixth.
        var a = 1_200_000; repeat(5) { a = HomeCam.askFor(1_200_000, a, a * 2L) }; assertTrue(a in 500_000..700_000)
        var b = 1_200_000; repeat(9) { b = HomeCam.askFor(1_200_000, b, 2_500_000) }; assertEquals(200_000, b)
        assertEquals(1_200_000, HomeCam.askFor(1_200_000, 1_000_000, 300_000)) // a quiet picture needs less: never more than wanted
    }
}
