#!/bin/sh
# 전체 단위 테스트 (설치할 것 없음)
set -e
cd "$(dirname "$0")/.."
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
(cd tests && "$JSC" -m ./test_core.js)
python3 -m unittest discover -s tests -p 'test_*.py'
