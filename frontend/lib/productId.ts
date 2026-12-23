/** Гаргалтын дугаар: cuid, эсвэл 2026-08-ны шилжилтээр үүссэн uuid. */
const PRODUCT_ID = /^(?:c[a-z0-9]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

export const isProductId = (id: string): boolean => PRODUCT_ID.test(id);
