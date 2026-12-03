package com.krrpulse.race;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.concurrent.ThreadLocalRandom;

public final class Ids {
    private static final DateTimeFormatter RUN_FMT = DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss");

    private Ids() {}

    /** e.g. run_20261203_160100_a1b2 (format from spec section 4.1). */
    public static String newRunId() {
        return "run_" + LocalDateTime.now().format(RUN_FMT) + "_" + hex4();
    }

    public static String newReplayId() {
        return "replay_" + hex4();
    }

    private static String hex4() {
        return String.format("%04x", ThreadLocalRandom.current().nextInt(0x10000));
    }
}
