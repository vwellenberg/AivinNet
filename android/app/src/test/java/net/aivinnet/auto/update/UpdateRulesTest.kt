package net.aivinnet.auto.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateRulesTest {

    private val sha256 = "0123456789abcdef".repeat(4)

    private fun json(
        versionCode: String = "158",
        versionName: String = "\"0.1.158\"",
        size: String = "6759435",
        sha256: String = "\"${this.sha256}\"",
    ) = """{"versionCode": $versionCode, "versionName": $versionName, "size": $size, "sha256": $sha256}"""

    @Test
    fun `reads what the workflow writes, and ignores what a later one may add`() {
        val expected = UpdateInfo(158, "0.1.158", 6_759_435, sha256)
        assertEquals(expected, UpdateRules.parse(json()))
        assertEquals(expected, UpdateRules.parse(json().replaceFirst("{", """{"notes": ["new"], """)))
        assertEquals("what is remembered", expected, UpdateRules.parse(UpdateRules.encode(expected)))
    }

    @Test
    fun `an answer that is not complete or makes no sense is none`() {
        val broken = listOf(
            "",
            "<html>Not Found</html>",
            "[]",
            "{}",
            """{"versionCode": 158, "versionName": "0.1.158", "size": 6759435}""",
            json(versionCode = "\"158\""),
            json(versionCode = "158.5"),
            json(versionCode = "null"),
            json(versionCode = "0"),
            json(versionCode = "-1"),
            json(versionName = "158"),
            json(versionName = "\"\""),
            json(versionName = "\"0.1 <b>\""),
            json(versionName = "\"${"1".repeat(33)}\""),
            json(size = "\"6759435\""),
            json(size = "0"),
            json(size = "${200L * 1024 * 1024 + 1}"),
            json(sha256 = "null"),
            json(sha256 = "\"${sha256.drop(1)}\""),
            json(sha256 = "\"${sha256.uppercase()}\""),
            json(sha256 = "\"${"g".repeat(64)}\""),
        )
        for (text in broken) assertNull(text, UpdateRules.parse(text))
    }

    @Test
    fun `only a higher version code is newer`() {
        val info = UpdateInfo(158, "0.1.158", 1, sha256)
        assertTrue(UpdateRules.isNewer(info, installed = 157))
        assertFalse(UpdateRules.isNewer(info, installed = 158))
        assertFalse(UpdateRules.isNewer(info, installed = 159))
    }

    @Test
    fun `asks again six hours after an answer, and a quarter of an hour after a failure`() {
        val now = 1_800_000_000_000L
        val minute = 60_000L
        val hour = 60 * minute
        fun due(answer: Long, attempt: Long) = UpdateRules.isDue(now, lastAnswer = answer, lastAttempt = attempt)

        assertTrue("never asked", due(0, 0))
        assertFalse(due(now - 6 * hour + 1, now - 6 * hour))
        assertTrue(due(now - 6 * hour, now - 6 * hour))
        assertFalse("the last one failed", due(now - 9 * hour, now - 15 * minute + 1))
        assertTrue(due(now - 9 * hour, now - 15 * minute))
        assertTrue("the clock was set back", due(now + hour, now + hour))
    }
}
