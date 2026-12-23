#!/bin/sh
# Rebuilds src/engine/look/look.wasm from crates/look. Needs Rust (last built with 1.100.1) and its
# wasm32-unknown-unknown target; CARGO_HOME, RUSTUP_HOME and CARGO_TARGET_DIR are respected.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cargo_home=${CARGO_HOME:-$HOME/.cargo}
PATH="$cargo_home/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$root/crates/look/target}"
# The remaps keep local paths out of the panic messages.
export RUSTFLAGS="-C target-feature=+simd128 --remap-path-prefix=$cargo_home=cargo --remap-path-prefix=$root=rast"
cargo build --release --locked --target wasm32-unknown-unknown --manifest-path "$root/crates/look/Cargo.toml"
cp "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/look.wasm" "$root/src/engine/look/look.wasm"
ls -l "$root/src/engine/look/look.wasm"
