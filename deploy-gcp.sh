#!/usr/bin/env bash
set -euo pipefail

# One-command 100% Google Cloud (GCP) Cloud Run deployment for Formula 1 GeminiNeon Multiplayer!
# Prerequisites: gcloud auth login && gcloud config set project formula1-gemini-neon-rs

PROJECT_ID="${GCP_PROJECT_ID:-formula1-gemini-neon-rs}"
REGION="${GCP_REGION:-europe-west1}"
SERVICE_NAME="${GCP_SERVICE_NAME:-f1-gemini-neon-mp}"
MIN_PUBLIC_ONLINE="${MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY:-10}"

echo "▶ Enabling Cloud Run & Cloud Build APIs on ${PROJECT_ID}..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  --project="${PROJECT_ID}"

echo "▶ Deploying authoritative 25 Hz WebSocket server to Google Cloud Run (${REGION})..."
# Note: --max-instances=1 keeps all live lobbies in shared RAM with zero split-brain (~500+ concurrent racers!).
gcloud run deploy "${SERVICE_NAME}" \
  --source=./server \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --allow-unauthenticated \
  --session-affinity \
  --timeout=3600 \
  --cpu=1 \
  --memory=512Mi \
  --min-instances=0 \
  --max-instances=1 \
  --concurrency=500 \
  --set-env-vars="FIREBASE_PROJECT_ID=${PROJECT_ID},MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY=${MIN_PUBLIC_ONLINE}"

HTTPS_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
WSS_URL="${HTTPS_URL/https:\/\//wss://}"

echo ""
echo "✅ Deployed to Google Cloud Run!"
echo "   Health check : ${HTTPS_URL}/health"
echo "   WebSocket URL: ${WSS_URL}"
echo ""
echo "Next step: Set VITE_MP_SERVER_URL=${WSS_URL} in .env.local & Vercel/Firebase Hosting environment variables!"
