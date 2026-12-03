package com.krrpulse;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

/** Brokers are connected lazily, so the context starts without Docker running. */
@SpringBootTest
class ApplicationContextTest {
    @Test
    void contextLoads() {
    }
}
