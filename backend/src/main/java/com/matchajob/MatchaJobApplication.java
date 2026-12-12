package com.matchajob;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.FilterType;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

@SpringBootApplication
@EntityScan(basePackages = {
    "com.matchajob.auth",
    "com.matchajob.billing",
    "com.matchajob.client",
    "com.matchajob.common",
    "com.matchajob.config",
    "com.matchajob.health",
    "com.matchajob.cv",
    "com.matchajob.media",
    "com.matchajob.processing",
    "com.matchajob.matching",
    "com.matchajob.application",
    "com.matchajob.savedjob",
    "com.matchajob.user",
    "com.matchajob.api.recruitment.model"
})
@EnableJpaRepositories(basePackages = {
    "com.matchajob.auth",
    "com.matchajob.billing",
    "com.matchajob.cv",
    "com.matchajob.media",
    "com.matchajob.processing",
    "com.matchajob.matching",
    "com.matchajob.application",
    "com.matchajob.savedjob",
    "com.matchajob.user",
    "com.matchajob.api.recruitment.repository"
})
public class MatchaJobApplication {

    public static void main(String[] args) {
        SpringApplication.run(MatchaJobApplication.class, args);
    }
}
