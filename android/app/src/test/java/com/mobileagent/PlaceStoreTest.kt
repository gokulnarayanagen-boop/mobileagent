package com.mobileagent

import com.mobileagent.agent.PlaceStore
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaceStoreTest {
    private val now = 1_800_000_000_000L

    @Test
    fun ringsForTheRightWayOnly() {
        val leave = JSONObject("""{"id":"a","on":"leave"}""")
        assertTrue(PlaceStore.rings(leave, arrived = false, now = now))
        assertFalse(PlaceStore.rings(leave, arrived = true, now = now))
        assertTrue(PlaceStore.rings(JSONObject("""{"id":"a","on":"enter"}"""), arrived = true, now = now))
    }

    @Test
    fun notTwiceNotDoneAndNotTooEarly() {
        assertFalse(PlaceStore.rings(JSONObject("""{"on":"leave","rangAt":${now - 60_000}}"""), false, now))
        assertTrue(PlaceStore.rings(JSONObject("""{"on":"leave","rangAt":${now - 3_600_000}}"""), false, now))
        assertFalse(PlaceStore.rings(JSONObject("""{"on":"leave","doneAt":5}"""), false, now))
        assertFalse(PlaceStore.rings(JSONObject("""{"on":"leave","from":${now + 1000}}"""), false, now))
    }
}
