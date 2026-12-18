# ---- Stage 1: build the jar (needs the JDK and Maven) ----
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /app

# Copy only pom.xml first and download dependencies. Docker caches this layer,
# so dependencies are re-downloaded only when pom.xml changes, not on every code change.
COPY pom.xml .
RUN mvn -B -q dependency:go-offline

COPY src ./src
# Tests are run by CI (they need Docker for Testcontainers), not during the image build.
RUN mvn -B -q package -DskipTests

# Unpack the fat jar into app.jar + lib/. The JVM's AOT cache (below) only works with
# plain jars on the classpath, not with jars nested inside a Spring Boot fat jar.
RUN java -Djarmode=tools -jar target/*.jar extract --destination extracted \
    && mv extracted/*.jar extracted/app.jar

# ---- Stage 2: the image that actually runs (JRE only, no Maven, no source code) ----
# The code is compiled for Java 17 but runs on Java 25, for its AOT cache (see below).
FROM eclipse-temurin:25-jre
WORKDIR /app

COPY --from=build /app/extracted ./

# Training run: start the application once and stop it as soon as the context is ready,
# recording the loaded and linked classes into app.aot. Later starts map that file instead of
# loading every class from the jars again. There is no database during the image build, so
# this run skips everything that would connect to one (Flyway, schema validation, scheduled jobs).
# -XX:-AOTClassLinking keeps the cache optional: with pre-linked classes, a JVM that cannot
# restore the cached heap objects refuses to start, which is what happened on Render. Without
# them it skips whatever part of the cache it cannot use and starts normally. On one CPU the
# cache still cuts startup from about 12 s to 8 s.
RUN java -XX:+UseSerialGC -Xmx300m -XX:-AOTClassLinking -XX:AOTCacheOutput=app.aot \
    -Dspring.context.exit=onRefresh \
    -Dspring.flyway.enabled=false \
    -Dspring.jpa.hibernate.ddl-auto=none \
    -Dspring.jpa.properties.hibernate.boot.allow_jdbc_metadata_access=false \
    -Dspring.jpa.database-platform=org.hibernate.dialect.MySQLDialect \
    -Dscheduling.enabled=false \
    -jar app.jar

# Do not run the application as root.
RUN useradd --system --no-create-home ledger
USER ledger

EXPOSE 8080
# Serial GC suits a small single-CPU instance. A 300 MB heap leaves room for the rest of the JVM
# within the free instance's 512 MB of RAM. Keep both flags in step with the training run above,
# so the cache matches. If it does not, the JVM logs an [aot] error and starts without it.
ENTRYPOINT ["java", "-XX:+UseSerialGC", "-Xmx300m", "-XX:AOTCache=app.aot", "-jar", "app.jar"]
