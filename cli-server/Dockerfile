# Multi-stage build: tiny final image with just the binary + CA certs.
FROM golang:1.26-alpine AS build
WORKDIR /src

# Copy everything first so `go mod tidy` can scan imports. (We sacrifice some
# layer caching here, but the alternative — pre-caching deps with just go.mod
# — needs a committed go.sum, which we don't ship in tree on first deploy.)
COPY . .

# Resolve go.sum if missing or outdated; then build. CGO disabled for a fully
# static binary.
RUN go mod tidy
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/cli-server .

# dmosh-cli: dmosh's own engine (dmosh-core, pinned to a published commit in
# dmosh-cli/Cargo.toml), so the portfolio TUI can mosh clips for real.
FROM rust:1.83-alpine AS dmosh
RUN apk add --no-cache musl-dev git
WORKDIR /src
COPY dmosh-cli/Cargo.toml dmosh-cli/Cargo.lock ./
COPY dmosh-cli/src ./src
RUN cargo build --release --locked

# ContinuoNet: the page's own player and recorded keys, at a published commit. To follow a change to the page,
# push it, run scripts/build-continuonet.sh and move this commit.
FROM python:3.14-alpine3.22 AS continuonet
RUN apk add --no-cache git ffmpeg && pip install --no-cache-dir --only-binary :all: numpy==2.4.2
WORKDIR /src
ARG CONTINUONET_COMMIT=b084de7
RUN git clone -q --filter=blob:none --no-checkout https://github.com/cbassuarez/cbassuarez.github.io site \
 && cd site && git sparse-checkout set --no-cone /public/labs/continuonet/ && git checkout -q "$CONTINUONET_COMMIT"
COPY continuonet/prepare.py continuonet/perform.py ./
RUN python prepare.py site/public/labs/continuonet /opt/continuonet

FROM python:3.14-alpine3.22
# ffmpeg: dmosh-core transcodes with it, the TUI makes and decodes clips with it.
RUN apk add --no-cache ca-certificates ffmpeg libstdc++ && pip install --no-cache-dir --only-binary :all: numpy==2.4.2
COPY --from=continuonet /opt/continuonet /opt/continuonet
COPY --from=build /out/cli-server /usr/local/bin/cli-server
COPY tenney/LICENSE tenney/SOURCES.md /usr/share/licenses/tenney/
COPY --from=dmosh /src/target/release/dmosh-cli /usr/local/bin/dmosh-cli
EXPOSE 2222
EXPOSE 1965
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/cli-server"]
