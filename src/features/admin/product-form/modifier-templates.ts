export type ModifierTemplateOption = {
  nameHe: string;
  nameAr: string;
  nameEn: string;
  priceDelta?: number;
};

export type ModifierTemplate = {
  id: string;
  labelKey: string;
  nameHe: string;
  nameAr: string;
  nameEn: string;
  selectionType: "single" | "multiple";
  required: boolean;
  options: ModifierTemplateOption[];
};

export const MODIFIER_TEMPLATES: ModifierTemplate[] = [
  {
    id: "ice",
    labelKey: "admin.productForm.templateIce",
    nameHe: "קרח",
    nameAr: "الثلج",
    nameEn: "Ice",
    selectionType: "single",
    required: false,
    options: [
      { nameHe: "עם קרח", nameAr: "مع ثلج", nameEn: "With ice" },
      { nameHe: "בלי קרח", nameAr: "بدون ثلج", nameEn: "No ice" },
      { nameHe: "מעט קרח", nameAr: "ثلج قليل", nameEn: "Light ice" },
      { nameHe: "הרבה קרח", nameAr: "ثلج كثير", nameEn: "Extra ice" },
    ],
  },
  {
    id: "milk",
    labelKey: "admin.productForm.templateMilk",
    nameHe: "סוג חלב",
    nameAr: "نوع الحليب",
    nameEn: "Milk type",
    selectionType: "single",
    required: false,
    options: [
      { nameHe: "חלב רגיל", nameAr: "حليب عادي", nameEn: "Regular milk" },
      { nameHe: "חלב 1%", nameAr: "حليب 1%", nameEn: "1% milk" },
      { nameHe: "חלב סויה", nameAr: "حليب صويا", nameEn: "Soy milk" },
    ],
  },
  {
    id: "cup",
    labelKey: "admin.productForm.templateCup",
    nameHe: "סוג כוס",
    nameAr: "نوع الكوب",
    nameEn: "Cup type",
    selectionType: "single",
    required: false,
    options: [
      { nameHe: "כוס זכוכית", nameAr: "كوب زجاجي", nameEn: "Glass cup" },
      { nameHe: "כוס צבעונית", nameAr: "كوب ملوّن", nameEn: "Colored cup" },
      { nameHe: "כוס חד פעמית", nameAr: "كوب استعمال مرة واحدة", nameEn: "Disposable cup" },
    ],
  },
  {
    id: "sauces",
    labelKey: "admin.productForm.templateSauces",
    nameHe: "רטבים",
    nameAr: "صلصات",
    nameEn: "Sauces",
    selectionType: "multiple",
    required: false,
    options: [
      { nameHe: "קטשופ", nameAr: "كاتشب", nameEn: "Ketchup" },
      { nameHe: "מיונז", nameAr: "مايونيز", nameEn: "Mayonnaise" },
      { nameHe: "חרדל", nameAr: "خردل", nameEn: "Mustard" },
    ],
  },
  {
    id: "size",
    labelKey: "admin.productForm.templateSize",
    nameHe: "גודל",
    nameAr: "الحجم",
    nameEn: "Size",
    selectionType: "single",
    required: true,
    options: [
      { nameHe: "קטן", nameAr: "صغير", nameEn: "Small" },
      { nameHe: "בינוני", nameAr: "وسط", nameEn: "Medium", priceDelta: 2 },
      { nameHe: "גדול", nameAr: "كبير", nameEn: "Large", priceDelta: 4 },
    ],
  },
  {
    id: "sandwich",
    labelKey: "admin.productForm.templateSandwich",
    nameHe: "תוספות לכריך",
    nameAr: "إضافات للساندويش",
    nameEn: "Sandwich toppings",
    selectionType: "multiple",
    required: false,
    options: [
      { nameHe: "חסה", nameAr: "خس", nameEn: "Lettuce" },
      { nameHe: "עגבניה", nameAr: "بندورة", nameEn: "Tomato" },
      { nameHe: "מלפפון חמוץ", nameAr: "خيار مخلل", nameEn: "Pickles" },
      { nameHe: "בצל", nameAr: "بصل", nameEn: "Onion", priceDelta: 1 },
    ],
  },
];

/**
 * Arabic / English of a template text, only while the Hebrew is still the template's own
 * (once someone changes the Hebrew, the old translations no longer fit and are dropped).
 */
export function templateTranslation(
  template: { nameHe: string; nameAr: string; nameEn: string } | null | undefined,
  nameHe: string
): { nameAr?: string; nameEn?: string } {
  if (!template || template.nameHe !== nameHe.trim()) return {};
  return { nameAr: template.nameAr, nameEn: template.nameEn };
}
