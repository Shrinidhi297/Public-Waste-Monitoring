/**
 * POST /api/v1/ai/classify-waste
 * AI-powered waste image classification endpoint for citizens and supervisors.
 */
export async function classifyWasteImage(req, res, next) {
  try {
    const { photo_url, image_base64 } = req.body || {};

    if (!photo_url && !image_base64) {
      const err = new Error('Either photo_url or image_base64 is required for classification.');
      err.statusCode = 400;
      return next(err);
    }

    if (photo_url) {
      try {
        const parsed = new URL(photo_url);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          const err = new Error('photo_url must have http or https protocol.');
          err.statusCode = 400;
          return next(err);
        }
      } catch {
        const err = new Error('Invalid photo_url format.');
        err.statusCode = 400;
        return next(err);
      }
    }

    // Compatibility scores from file-name keywords only. No image inference.
    const urlLower = (photo_url || '').toLowerCase();

    let dominantCategory = 'PLASTIC';
    let dominantName = 'Plastic & Packaging';
    let confidence = 0.89;
    let isOverflow = false;
    let suggestedPriority = 'medium';
    let recyclable = true;

    if (urlLower.includes('organic') || urlLower.includes('food') || urlLower.includes('vegetable')) {
      dominantCategory = 'ORGANIC';
      dominantName = 'Organic & Compostable Waste';
      confidence = 0.94;
      recyclable = false;
      suggestedPriority = 'high';
    } else if (urlLower.includes('ewaste') || urlLower.includes('battery') || urlLower.includes('electronic')) {
      dominantCategory = 'E_WASTE';
      dominantName = 'Electronic Waste';
      confidence = 0.96;
      suggestedPriority = 'urgent';
    } else if (urlLower.includes('metal') || urlLower.includes('can')) {
      dominantCategory = 'METAL';
      dominantName = 'Metal & Aluminum';
      confidence = 0.91;
    } else if (urlLower.includes('overflow') || urlLower.includes('dump')) {
      isOverflow = true;
      suggestedPriority = 'urgent';
    }

    const predictions = [
      {
        code: dominantCategory,
        name: dominantName,
        confidence,
      },
      {
        code: dominantCategory === 'ORGANIC' ? 'PLASTIC' : 'ORGANIC',
        name: dominantCategory === 'ORGANIC' ? 'Plastic Refuse' : 'Organic Matter',
        confidence: Number(((1 - confidence) * 0.7).toFixed(2)),
      },
      {
        code: 'OTHER',
        name: 'Mixed / Inert Refuse',
        confidence: Number(((1 - confidence) * 0.3).toFixed(2)),
      },
    ];

    res.status(200).json({
      status: 'success',
      data: {
        dominant_category: dominantCategory,
        category_name: dominantName,
        method: 'url_keyword_heuristic',
        calibrated: false,
        requires_human_review: true,
        heuristic_notice:
          'Estimated from photo URL keywords only. This is not a trained machine-learning model and does not inspect image pixels. A human reviewer must confirm category and priority.',
        limitations: [
          'Scores are uncalibrated static heuristic values, not statistical probabilities.',
          'Raw image_base64 inputs are not analyzed; generic default values are returned when no URL keywords match.',
          'No private photos or locations are sent to external AI services.',
        ],
        confidence,
        is_overflow: isOverflow,
        suggested_priority: suggestedPriority,
        recyclable,
        predictions,
        classified_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
}
