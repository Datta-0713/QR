import { hindiItemPhrase, hindiNumber, hindiTableLabel, sanitizeSpeechText } from '../utils/sanitize.js';

/** Natural Hindi announcement text for a newly accepted order. */
export function buildNewOrderSpeech({ tableLabel, lines }) {
  const parts = (lines || [])
    .filter((line) => line.quantity > 0)
    .slice(0, 4)
    .map((line) => `${hindiNumber(line.quantity)} ${hindiItemPhrase(line.dishName, line.variantName)}`);
  const items = parts.length ? parts.join(', ') : 'खाने का';
  return sanitizeSpeechText(`${hindiTableLabel(tableLabel)} पर ${items} का नया ऑर्डर आया है।`);
}

/**
 * Example: Table 1 had 2 biryanis and one was removed:
 * "टेबल नंबर एक के ऑर्डर में से दो चिकन बिरयानी में एक बिरयानी कैंसिल की गई है।"
 */
export function buildCancellationSpeech({ tableLabel, dishName, variantName, originalQuantity, removedQuantity, remainingQuantity }) {
  const table = hindiTableLabel(tableLabel);
  const dish = sanitizeSpeechText(dishName, 80);
  const variant = sanitizeSpeechText(variantName, 40);
  const dishPhrase = variant && !/^(regular|standard|full|single)$/i.test(variant) ? `${variant} ${dish}` : dish;
  if (remainingQuantity <= 0) {
    return sanitizeSpeechText(
      `${table} के ऑर्डर में से ${hindiNumber(removedQuantity)} ${dishPhrase} पूरी तरह कैंसिल की गई है।`,
    );
  }
  const noun = variant && !/^(regular|half|full|standard|single)$/i.test(variant) ? variant : dish;
  return sanitizeSpeechText(
    `${table} के ऑर्डर में से ${hindiNumber(originalQuantity)} ${dishPhrase} में ${hindiNumber(removedQuantity)} ${noun} कैंसिल की गई है।`,
  );
}

export function buildReadySpeech({ tableLabel, dishName, variantName }) {
  const table = hindiTableLabel(tableLabel);
  const dish = sanitizeSpeechText(dishName, 80);
  const variant = sanitizeSpeechText(variantName, 40);
  return sanitizeSpeechText(`${table} का ऑर्डर तैयार है। ${variant ? `${variant} ` : ''}${dish}।`);
}
