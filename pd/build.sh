#!/bin/sh
# app.html(본문)을 일반 브라우저에서 바로 열 수 있는 index.html로 감싼다.
cd "$(dirname "$0")"
{
  printf '<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<style>body{margin:0}[hidden]{display:none!important}</style>\n</head>\n<body>\n'
  cat app.html
  printf '</body>\n</html>\n'
} > index.html
