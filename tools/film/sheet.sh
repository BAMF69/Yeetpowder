#!/bin/sh
# sheet.sh <shot> [cols] [rows]: contact sheet of a take's saved frames
ffmpeg -v error -y -framerate 1 -i "captures/trailer/$1/f_%05d.jpg" -vf "scale=480:-1,tile=${2:-4}x${3:-7}" -frames:v 1 "captures/trailer/$1.png"
