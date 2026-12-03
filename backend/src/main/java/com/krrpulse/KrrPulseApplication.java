package com.krrpulse;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class KrrPulseApplication {
    public static void main(String[] args) {
        SpringApplication.run(KrrPulseApplication.class, args);
    }
}
