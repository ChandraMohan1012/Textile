# TMS sim-v2 · Synthetic classifier

InstaBox run reported by the project team. This is a software demonstration. Keep the model unapproved. Physical ESP32 execution, sensor calibration and real garment accuracy remain unverified.

The simulation generated 3,000 garments with ten observations each. Average each channel over ten readings in order nir850, nir940, nir1050, moisture. Use normalized simulation inputs in [0,1]. The selected pipeline applies StandardScaler and multinomial logistic regression with C=10. The exported header includes the scaler. Do not standardize twice.

The 2,400 training garments gave 84.929% cross-validation macro F1. The 600 held-out garments gave 514 correct predictions, 85.67% accuracy and 85.60% macro F1 before review. Class recall was 77% for blend, 88% for cotton and 92% for polyester.

Return unknown below 0.70 maximum probability. The threshold was chosen on training predictions from cross-validation. Across all 3,000 generated records the fitted model produced 879 polyester, 851 cotton, 712 blend and 558 unknown. This distribution includes training records. An unknown decision requests review and cannot establish the composition of an unfamiliar fibre.

Desktop GCC parity matched 3,000 decisions with maximum probability error below 2e-7. The backend test in test.mjs substitutes a local business, paired device and session. It checks held scans and retry semantics for all four labels. No production model approval is required.
