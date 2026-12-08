# Architecture Update v1.1 — Text-first Multimodal Pipeline

Extend the existing architecture with conditional vision processing and sequential model loading.

## Processing Strategy

1. Retrieve post text, metadata and original media URLs through the X API.
2. Apply rule-based filtering and parsing where possible.
3. Process all relevant text announcements in a single batch using the selected local text LLM.
4. Identify missing information and announcements requiring image analysis.
5. Store image-processing tasks in a persistent Vision Queue.
6. Unload the text model before loading the vision model.
7. Process only relevant images using a local vision-capable model.
8. Extract performance times, meet-and-greet schedules and other supplementary information.
9. Unload the vision model after processing.
10. Merge text and image extraction results.
11. Validate, deduplicate and synchronize events with Google Calendar.

## Resource Constraints

- NVIDIA RTX 5060 with 8GB VRAM.
- Avoid simultaneous model loading.
- Minimize model switching.
- Prefer sequential batch processing.
- Benchmark actual RAM, VRAM and processing latency.
- Support CPU offloading where necessary.

## Data Storage

Maintain separate n8n Data Tables for:

- Sync State
- Raw Posts
- Processing Queue
- Events

Preserve field-level source evidence and flag conflicting or incomplete information for review.

## Model Selection

Benchmark the existing Qwen3.5 9B model before introducing additional models.

Evaluate gpt-oss-20b for text extraction and Qwen3.5 9B for vision extraction. Select models based on measured accuracy, resource consumption and reliability.

## Scope Control

Implement the text-only MVP first. Add conditional vision processing after the core pipeline is validated.

Do not introduce external databases, additional servers, standalone applications or paid AI APIs unless justified by demonstrated requirements.
