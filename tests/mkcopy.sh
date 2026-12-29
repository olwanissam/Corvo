#!/bin/bash
# Make a fresh copy of the app's source, named by the first argument, with a new empty data folder. Deletes nothing.
set -e
V="${TEST_WORK:?the folder the tests work in, set by tests/run.mjs}"
mkdir -p "$V/$1/data"
cp -r "$V/app/server" "$V/app/src" "$V/app/hello" "$V/app/demo" "$V/app/package.json" "$V/app/index.html" "$V/app/tsconfig.json" "$V/$1/"
ln -sfn ../app/node_modules "$V/$1/node_modules"
ln -sfn ../app/dist "$V/$1/dist"
ln -sfn ../app/.wake "$V/$1/.wake"
