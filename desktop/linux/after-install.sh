#!/bin/sh
# Runs as root when the FilmLab .deb is installed: lets the logged-in user use USB scanners.
cat > /etc/udev/rules.d/70-filmlab-scanners.rules <<'EOF'
# FilmLab: let the logged-in user use USB scanners
SUBSYSTEM=="usb", ATTRS{idVendor}=="04a9", ATTRS{idProduct}=="1901", MODE="0666", TAG+="uaccess"
SUBSYSTEM=="usb", ENV{libsane_matched}=="yes", MODE="0666", TAG+="uaccess"
EOF
udevadm control --reload-rules 2>/dev/null || true
udevadm trigger --subsystem-match=usb --action=add 2>/dev/null || true
exit 0
