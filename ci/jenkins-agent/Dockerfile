# Jenkins inbound agent with Java 21
FROM jenkins/inbound-agent:jdk21

ENV PATH="/opt/java/openjdk/bin:${PATH}"

USER root

# Copy Node.js 20 and npm from the official Node image
COPY --from=node:20-bookworm-slim /usr/local/ /usr/local/

# Install required utilities
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates \
       curl \
       git \
    && rm -rf /var/lib/apt/lists/*

# Install a Docker CLI matching your host Docker version
ARG DOCKER_VERSION=29.1.3

RUN curl -fsSL \
    "https://download.docker.com/linux/static/stable/x86_64/docker-${DOCKER_VERSION}.tgz" \
    -o /tmp/docker.tgz \
    && tar -xzf /tmp/docker.tgz -C /tmp \
    && install -m 0755 /tmp/docker/docker /usr/local/bin/docker \
    && rm -rf /tmp/docker /tmp/docker.tgz

# Return to the unprivileged Jenkins user
USER jenkins

WORKDIR /home/jenkins/agent
