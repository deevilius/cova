#!/bin/bash
# Runs once on first start of the gvenzl/oracle-free container.
set -e
sqlplus -s "${APP_USER}/${APP_USER_PASSWORD}@//localhost/FREEPDB1" @/opt/voight/schema/orders.sql
