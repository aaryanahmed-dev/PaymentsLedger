package com.aaryanahmed.paymentsledger.common;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Keeps the hosted demo from going to sleep. Render's free plan stops a service after 15 minutes
 * without inbound traffic, and waking it takes one to two minutes. GitHub's scheduled workflow
 * was meant to prevent that, but GitHub runs it hours late, so this job calls the application's
 * own public URL every few minutes instead: the request goes out through Render's edge and back
 * in, so it counts as traffic.
 *
 * keep-awake.url defaults to RENDER_EXTERNAL_URL, which Render sets itself, so the job does
 * nothing locally or in tests.
 */
@Component
public class KeepAwakeJob {

    private static final Logger log = LoggerFactory.getLogger(KeepAwakeJob.class);

    private final String url;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public KeepAwakeJob(@Value("${keep-awake.url:}") String baseUrl) {
        this.url = baseUrl.isBlank() ? "" : baseUrl.replaceAll("/+$", "") + "/actuator/health/liveness";
    }

    @Scheduled(fixedDelayString = "${keep-awake.interval-ms}", initialDelayString = "${keep-awake.interval-ms}")
    public void ping() {
        if (url.isEmpty()) {
            return;
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(30))
                    .GET()
                    .build();
            int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            log.debug("Keep-awake ping to {} returned {}", url, status);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            log.warn("Keep-awake ping to {} failed: {}", url, e.toString());
        }
    }
}
