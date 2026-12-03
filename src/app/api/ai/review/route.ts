import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getBlobCommandOptions } from "@/lib/blob-server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import { verifyFirebaseIdToken } from "@/lib/firebase-token";
import {
  INTENSITY_RUBRIC,
  computeIssueRewardState,
  diffIssueRewardStates,
  isValidIntensityLevel,
  type ApprovedReportContribution,
  type IntensityLevel,
} from "@/lib/scoring";
import type { ApprovedReporterEntry } from "@/lib/types";

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const AUTO_APPROVE_CONFIDENCE_THRESHOLD = 0.75;
const MAX_INLINE_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB for inline multimodal Gemini request

interface GeminiVerdict {
  verdict: "valid" | "invalid" | "uncertain";
  confidence: number;
  intensityLevel: IntensityLevel;
  matchedIssueId: string | null;
  suggestedIssueTitle: string;
  reason: string;
}

function timestampToMs(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (
    value &&
    typeof value === "object" &&
    "seconds" in value &&
    typeof (value as { seconds: unknown }).seconds === "number"
  ) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return fallback;
}

async function readStreamToBuffer(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Buffer | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

async function callGeminiReview(input: {
  apiKey: string;
  mediaBase64: string;
  mediaMimeType: string;
  locationLabel: string;
  description: string;
  existingOpenIssues: Array<{
    id: string;
    title: string;
    intensityLevel: IntensityLevel;
  }>;
}): Promise<GeminiVerdict> {
  const rubricText = INTENSITY_RUBRIC.map(
    (r) =>
      `Level ${r.level} (${r.severity} — ${r.themeName}, ${r.baselinePoints} pts): ${r.guidance}`,
  ).join("\n");

  const existingIssuesText =
    input.existingOpenIssues.length > 0
      ? input.existingOpenIssues
          .map((i) => `- id="${i.id}" | title="${i.title}" | level=${i.intensityLevel}`)
          .join("\n")
      : "None";

  const prompt = [
    "You are an automated campus facility report reviewer for the CCS-SUMMIT Hackathon.",
    "Inspect the attached photo or video evidence together with the student's location and description.",
    "Decide whether this is a genuine campus facility problem (broken fixture, leak, electrical/lighting hazard, damaged furniture/equipment, sanitation or safety issue, etc.) vs spam, blank/unreadable media, joke/selfie, or unrelated photo.",
    "",
    "Intensity rubric:",
    rubricText,
    "",
    `Reported location: ${input.locationLabel}`,
    `Student description: ${input.description}`,
    "",
    "Existing unresolved issues at this exact location:",
    existingIssuesText,
    "",
    "Instructions:",
    "- Set verdict to 'valid' ONLY if the media clearly supports a real campus facility issue matching the description.",
    "- Set verdict to 'invalid' if the evidence is spam, fake, unrelated, or clearly shows no facility problem.",
    "- Set verdict to 'uncertain' if blurry, dark, ambiguous, or hard to verify without a human admin.",
    "- Set confidence between 0.0 and 1.0.",
    "- Pick intensityLevel (integer 1 to 5) strictly from the rubric above.",
    "- If this clearly refers to one of the existing unresolved issues at this location, return its exact id in matchedIssueId; otherwise return null.",
    "- Provide a concise suggestedIssueTitle (under 70 chars) describing the underlying fixture problem.",
    "- Provide a short 1-sentence reason explaining your decision.",
  ].join("\n");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(input.apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: input.mediaMimeType,
                  data: input.mediaBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              verdict: {
                type: "STRING",
                enum: ["valid", "invalid", "uncertain"],
              },
              confidence: { type: "NUMBER" },
              intensityLevel: { type: "INTEGER" },
              matchedIssueId: { type: "STRING", nullable: true },
              suggestedIssueTitle: { type: "STRING" },
              reason: { type: "STRING" },
            },
            required: [
              "verdict",
              "confidence",
              "intensityLevel",
              "suggestedIssueTitle",
              "reason",
            ],
          },
        },
      }),
    },
  );

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 180)}`);
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  const verdict =
    parsed.verdict === "valid" || parsed.verdict === "invalid"
      ? parsed.verdict
      : "uncertain";
  const confidenceRaw = Number(parsed.confidence);
  const confidence = Number.isFinite(confidenceRaw)
    ? Math.max(0, Math.min(1, confidenceRaw))
    : 0;
  const levelRaw = Number(parsed.intensityLevel);
  const intensityLevel: IntensityLevel = isValidIntensityLevel(levelRaw) ? levelRaw : 2;
  const matchedRaw =
    typeof parsed.matchedIssueId === "string" && parsed.matchedIssueId.trim()
      ? parsed.matchedIssueId.trim()
      : null;
  const validMatchedId =
    matchedRaw && input.existingOpenIssues.some((i) => i.id === matchedRaw)
      ? matchedRaw
      : null;

  return {
    verdict,
    confidence,
    intensityLevel,
    matchedIssueId: validMatchedId,
    suggestedIssueTitle:
      typeof parsed.suggestedIssueTitle === "string" && parsed.suggestedIssueTitle.trim()
        ? parsed.suggestedIssueTitle.trim().slice(0, 80)
        : `${input.locationLabel} facility issue`,
    reason:
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 240)
        : "Automated review completed.",
  };
}

export async function POST(request: Request) {
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiApiKey || !isFirebaseAdminConfigured()) {
    return NextResponse.json({
      outcome: "skipped",
      reason:
        "AI auto-review is waiting for GEMINI_API_KEY and FIREBASE_SERVICE_ACCOUNT_JSON in Vercel.",
    });
  }

  const adminDb = getAdminDb();
  if (!adminDb) {
    return NextResponse.json({
      outcome: "skipped",
      reason: "Firebase Admin credentials could not be initialized.",
    });
  }

  const caller = await verifyFirebaseIdToken(request);
  if (!caller) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: { reportId?: unknown };
  try {
    body = (await request.json()) as { reportId?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const reportId = typeof body.reportId === "string" ? body.reportId.trim() : "";
  if (!reportId) {
    return NextResponse.json({ error: "reportId is required." }, { status: 400 });
  }

  const reportRef = adminDb.collection("reports").doc(reportId);
  const reportSnap = await reportRef.get();
  if (!reportSnap.exists) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }

  const reportData = reportSnap.data() as Record<string, unknown>;
  const studentUid = String(reportData.studentUid ?? "");

  // Only the report's student or an admin can invoke AI review on this report
  if (caller.uid !== studentUid) {
    const callerUserSnap = await adminDb.collection("users").doc(caller.uid).get();
    if (callerUserSnap.data()?.role !== "admin") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
  }

  if (reportData.status === "approved") {
    return NextResponse.json({
      outcome: "already_approved",
      issueId: reportData.issueId ?? null,
    });
  }

  const locationKey = String(reportData.locationKey ?? "");
  const locationLabel = String(reportData.locationLabel ?? "Campus location");
  const description = String(reportData.description ?? "");
  const mediaUrl = String(reportData.mediaUrl ?? "");

  // Fetch existing open issues at this exact normalized location for duplicate matching
  const issuesSnap = await adminDb
    .collection("issues")
    .where("locationKey", "==", locationKey)
    .get();

  const existingOpenIssues = issuesSnap.docs
    .map((doc) => ({ id: doc.id, data: doc.data() as Record<string, unknown> }))
    .filter(({ data }) => data.status !== "resolved")
    .map(({ id, data }) => {
      const lvl = Number(data.intensityLevel);
      return {
        id,
        title: String(data.title ?? "Facility issue"),
        intensityLevel: (isValidIntensityLevel(lvl) ? lvl : 2) as IntensityLevel,
      };
    });

  // Download evidence from private Vercel Blob store
  let mediaBuffer: Buffer | null = null;
  let mediaMimeType = "image/jpeg";
  try {
    const blobResult = await get(mediaUrl, {
      access: "private",
      ...getBlobCommandOptions(),
    });
    if (blobResult && blobResult.statusCode === 200 && blobResult.stream) {
      mediaMimeType = blobResult.blob.contentType || mediaMimeType;
      mediaBuffer = await readStreamToBuffer(blobResult.stream, MAX_INLINE_MEDIA_BYTES);
    }
  } catch (err) {
    const reason =
      err instanceof Error
        ? `Could not fetch evidence for AI review: ${err.message}`
        : "Could not fetch evidence for AI review.";
    await reportRef.update({
      aiReview: {
        verdict: "uncertain",
        confidence: 0,
        suggestedIntensityLevel: 2,
        suggestedIssueTitle: `${locationLabel} facility issue`,
        matchedIssueId: existingOpenIssues[0]?.id ?? null,
        reason,
        model: GEMINI_MODEL,
        reviewedAtMs: Date.now(),
      },
    });
    return NextResponse.json({ outcome: "needs_admin", reason });
  }

  if (!mediaBuffer) {
    const reason =
      "Media file exceeds 15 MB inline AI limit — queued for human admin review.";
    await reportRef.update({
      aiReview: {
        verdict: "uncertain",
        confidence: 0,
        suggestedIntensityLevel: 2,
        suggestedIssueTitle: `${locationLabel} facility issue`,
        matchedIssueId: existingOpenIssues[0]?.id ?? null,
        reason,
        model: GEMINI_MODEL,
        reviewedAtMs: Date.now(),
      },
    });
    return NextResponse.json({ outcome: "needs_admin", reason });
  }

  let verdict: GeminiVerdict;
  try {
    verdict = await callGeminiReview({
      apiKey: geminiApiKey,
      mediaBase64: mediaBuffer.toString("base64"),
      mediaMimeType,
      locationLabel,
      description,
      existingOpenIssues,
    });
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : "AI review failed; queued for human admin.";
    await reportRef.update({
      aiReview: {
        verdict: "uncertain",
        confidence: 0,
        suggestedIntensityLevel: 2,
        suggestedIssueTitle: `${locationLabel} facility issue`,
        matchedIssueId: existingOpenIssues[0]?.id ?? null,
        reason,
        model: GEMINI_MODEL,
        reviewedAtMs: Date.now(),
      },
    });
    return NextResponse.json({ outcome: "needs_admin", reason });
  }

  const aiReviewRecord = {
    verdict: verdict.verdict,
    confidence: verdict.confidence,
    suggestedIntensityLevel: verdict.intensityLevel,
    suggestedIssueTitle: verdict.suggestedIssueTitle,
    matchedIssueId: verdict.matchedIssueId,
    reason: verdict.reason,
    model: GEMINI_MODEL,
    reviewedAtMs: Date.now(),
  };

  // Uncertain or likely-invalid reports stay in Pending review with AI warning for human admin
  if (
    verdict.verdict !== "valid" ||
    verdict.confidence < AUTO_APPROVE_CONFIDENCE_THRESHOLD
  ) {
    await reportRef.update({ aiReview: aiReviewRecord });
    return NextResponse.json({
      outcome: "needs_admin",
      verdict: verdict.verdict,
      confidence: verdict.confidence,
      reason: verdict.reason,
    });
  }

  // High-confidence valid report -> Atomic, idempotent auto-approval + point award transaction
  const txResult = await adminDb.runTransaction(async (tx) => {
    const freshReportSnap = await tx.get(reportRef);
    if (!freshReportSnap.exists) {
      return { outcome: "deleted" as const };
    }

    const raw = freshReportSnap.data() as Record<string, unknown>;
    if (raw.status === "approved") {
      return {
        outcome: "already_approved" as const,
        issueId: String(raw.issueId ?? ""),
        issueTitle: String(raw.issueTitle ?? ""),
      };
    }

    let issueRef = adminDb.collection("issues").doc();
    let existingIssueData: Record<string, unknown> | null = null;

    if (verdict.matchedIssueId) {
      const candidateRef = adminDb.collection("issues").doc(verdict.matchedIssueId);
      const candidateSnap = await tx.get(candidateRef);
      if (candidateSnap.exists && candidateSnap.data()?.status !== "resolved") {
        issueRef = candidateRef;
        existingIssueData = candidateSnap.data() as Record<string, unknown>;
      }
    }

    const issueTitle = existingIssueData
      ? String(existingIssueData.title ?? verdict.suggestedIssueTitle)
      : verdict.suggestedIssueTitle;

    const existingLvlRaw = Number(existingIssueData?.intensityLevel);
    const effectiveIntensity: IntensityLevel =
      existingIssueData && isValidIntensityLevel(existingLvlRaw)
        ? existingLvlRaw
        : verdict.intensityLevel;

    const submittedAtMs = timestampToMs(
      raw.submittedAt,
      timestampToMs(raw.submittedAtClientMs, Date.now()),
    );

    const prevReporters: Record<string, ApprovedReporterEntry> =
      existingIssueData?.approvedReporters &&
      typeof existingIssueData.approvedReporters === "object"
        ? { ...(existingIssueData.approvedReporters as Record<string, ApprovedReporterEntry>) }
        : {};

    const prevContributions: ApprovedReportContribution[] = Object.values(
      prevReporters,
    ).map((entry) => ({
      reportId: entry.reportId,
      studentUid: entry.studentUid,
      submittedAtMs: entry.submittedAtMs,
    }));

    const previousState =
      existingIssueData && prevContributions.length > 0
        ? computeIssueRewardState(
            issueRef.id,
            effectiveIntensity,
            prevContributions,
          )
        : null;

    const repStudentUid = String(raw.studentUid ?? "");
    const repStudentName = String(raw.studentName ?? "Student");
    const repStudentId = String(raw.studentId ?? "");

    const nextReporters: Record<string, ApprovedReporterEntry> = { ...prevReporters };
    const existingForStudent = nextReporters[repStudentUid];
    if (
      !existingForStudent ||
      submittedAtMs < existingForStudent.submittedAtMs ||
      (submittedAtMs === existingForStudent.submittedAtMs &&
        reportId < existingForStudent.reportId)
    ) {
      nextReporters[repStudentUid] = {
        reportId,
        studentUid: repStudentUid,
        studentName: repStudentName,
        studentId: repStudentId,
        submittedAtMs,
      };
    }

    const nextContributions: ApprovedReportContribution[] = Object.values(
      nextReporters,
    ).map((entry) => ({
      reportId: entry.reportId,
      studentUid: entry.studentUid,
      submittedAtMs: entry.submittedAtMs,
    }));

    const nextState = computeIssueRewardState(
      issueRef.id,
      effectiveIntensity,
      nextContributions,
    );
    const deltas = diffIssueRewardStates(previousState, nextState);

    // All reads before writes
    const userSnaps = new Map<string, Record<string, unknown>>();
    for (const delta of deltas) {
      const uSnap = await tx.get(adminDb.collection("users").doc(delta.studentUid));
      if (uSnap.exists) {
        userSnaps.set(delta.studentUid, uSnap.data() as Record<string, unknown>);
      }
    }

    const nowMs = Date.now();
    const bonusWinnerEntry = nextState.bonusAward
      ? nextReporters[nextState.bonusAward.studentUid]
      : null;

    const issueBuilding = existingIssueData
      ? String(existingIssueData.building ?? raw.building ?? "")
      : String(raw.building ?? "");
    const issueRoom = existingIssueData
      ? String(existingIssueData.roomArea ?? raw.roomArea ?? "")
      : String(raw.roomArea ?? "");
    const issueLocationKey = existingIssueData
      ? String(existingIssueData.locationKey ?? locationKey)
      : locationKey;
    const issueLocationLabel = existingIssueData
      ? String(existingIssueData.locationLabel ?? locationLabel)
      : locationLabel;

    tx.update(reportRef, {
      status: "approved",
      approvalSource: "ai",
      aiReview: aiReviewRecord,
      issueId: issueRef.id,
      issueTitle,
      intensityLevel: effectiveIntensity,
      reviewedAt: FieldValue.serverTimestamp(),
      reviewedBy: `ai:${GEMINI_MODEL}`,
    });

    tx.set(
      issueRef,
      {
        title: issueTitle,
        building: issueBuilding,
        roomArea: issueRoom,
        locationKey: issueLocationKey,
        locationLabel: issueLocationLabel,
        intensityLevel: effectiveIntensity,
        status: existingIssueData ? String(existingIssueData.status ?? "open") : "open",
        urgent: existingIssueData
          ? Boolean(existingIssueData.urgent)
          : effectiveIntensity === 5,
        approvedReporters: nextReporters,
        distinctStudentCount: nextState.distinctStudentCount,
        bonusWinnerUid: nextState.bonusAward?.studentUid ?? null,
        bonusWinnerName: bonusWinnerEntry?.studentName ?? null,
        bonusAmount: nextState.bonusAward?.points ?? 0,
        issueTotalPoints: nextState.issueTotalPoints,
        validatedAt: existingIssueData?.validatedAt ?? FieldValue.serverTimestamp(),
        validatedAtMs: existingIssueData
          ? timestampToMs(existingIssueData.validatedAt ?? existingIssueData.validatedAtMs, nowMs)
          : nowMs,
        updatedAt: FieldValue.serverTimestamp(),
        updatedAtMs: nowMs,
      },
      { merge: true },
    );

    for (const award of Object.values(nextState.baselineAwards)) {
      const reporterName = nextReporters[award.studentUid]?.studentName ?? "Campus Contributor";
      tx.set(adminDb.collection("pointAwards").doc(award.id), {
        ...award,
        studentName: reporterName,
        issueTitle,
        locationLabel: issueLocationLabel,
        updatedAt: FieldValue.serverTimestamp(),
        updatedAtMs: nowMs,
      });
    }

    if (nextState.bonusAward) {
      const bonusName =
        nextReporters[nextState.bonusAward.studentUid]?.studentName ?? "Campus Contributor";
      tx.set(adminDb.collection("pointAwards").doc(nextState.bonusAward.id), {
        ...nextState.bonusAward,
        studentName: bonusName,
        issueTitle,
        locationLabel: issueLocationLabel,
        updatedAt: FieldValue.serverTimestamp(),
        updatedAtMs: nowMs,
      });
    }

    for (const delta of deltas) {
      const existingUser = userSnaps.get(delta.studentUid);
      if (!existingUser) continue;

      const currentBaseline =
        typeof existingUser.baselinePoints === "number" ? existingUser.baselinePoints : 0;
      const currentBonus =
        typeof existingUser.bonusPoints === "number" ? existingUser.bonusPoints : 0;

      const nextBaseline = Math.max(0, currentBaseline + delta.baselineDelta);
      const nextBonus = Math.max(0, currentBonus + delta.bonusDelta);
      const nextTotal = nextBaseline + nextBonus;
      const displayName =
        typeof existingUser.name === "string" && existingUser.name.trim()
          ? existingUser.name.trim()
          : (nextReporters[delta.studentUid]?.studentName ?? "Campus Contributor");

      tx.update(adminDb.collection("users").doc(delta.studentUid), {
        baselinePoints: nextBaseline,
        bonusPoints: nextBonus,
        totalPoints: nextTotal,
      });

      tx.set(
        adminDb.collection("leaderboard").doc(delta.studentUid),
        {
          uid: delta.studentUid,
          name: displayName,
          baselinePoints: nextBaseline,
          bonusPoints: nextBonus,
          totalPoints: nextTotal,
          updatedAt: FieldValue.serverTimestamp(),
          updatedAtMs: nowMs,
        },
        { merge: true },
      );
    }

    return {
      outcome: "auto_approved" as const,
      issueId: issueRef.id,
      issueTitle,
      intensityLevel: effectiveIntensity,
      issueTotalPoints: nextState.issueTotalPoints,
      confidence: verdict.confidence,
      reason: verdict.reason,
    };
  });

  return NextResponse.json(txResult);
}
