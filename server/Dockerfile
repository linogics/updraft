# syntax=docker/dockerfile:1

# PocketBase uses a pure Go SQLite, so the build needs no C toolchain.
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/updraft-server .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 updraft && mkdir -p /pb/pb_data && chown -R updraft /pb
COPY --from=build /out/updraft-server /usr/local/bin/updraft-server
USER updraft
EXPOSE 8090
CMD ["updraft-server", "serve", "--http=0.0.0.0:8090", "--dir=/pb/pb_data"]
