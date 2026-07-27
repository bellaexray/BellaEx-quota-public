import { readJsonFile, writeJsonFile } from './data-store';
import { dataPath } from './data-paths';

export type CompanyBrand = 'bellaex' | 'gaochang';
export type CompanyLanguage = 'en-US' | 'zh-CN';

export type CompanyProfile = {
  supplierName: string; supplierContact: string; supplierTel: string; supplierEmail: string;
  beneficiaryBank: string; bankAddress: string; swiftCode: string; beneficiaryName: string; beneficiaryAccountNo: string;
  paymentTerms: string; deliveryTime: string; priceBasis: string; note: string; logo: string;
};

const bellaexProfile: CompanyProfile = {
  supplierName: 'Bellaex (Ningbo) Intelligent Equipment Co., Ltd.',
  supplierContact: 'Raymond Liu', supplierTel: '+86 138 1015 1555', supplierEmail: 'ray@bjgaochang.com',
  beneficiaryBank: 'BANK OF NINGBO',
  bankAddress: 'NO.345 NINGDONG ROAD, YINZHOU DISTRICT, NINGBO, P.R.CHINA, 315042',
  swiftCode: 'BKNBCN2N', beneficiaryName: 'Bellaex (Ningbo) Intelligent Equipment Co., Ltd.', beneficiaryAccountNo: '86021110000797283',
  paymentTerms: '30% by T/T within 7 calendar days after contract signing as down payment; 70% by T/T within 10 days before shipment.',
  deliveryTime: 'Shipment within 60 days after receiving the down payment and technical confirmation.',
  priceBasis: 'EX-Work and FOB prices are calculated above. Sea freight and insurance are not included unless separately agreed.',
  note: 'Bellaex engineers reserve the right to adjust process or equipment parameters for optimal plant design.',
  logo: '/bellaex-logo.png'
};

const gaochangProfile: CompanyProfile = {
  supplierName: '大连市高昌机器制造有限公司', supplierContact: '高美红', supplierTel: '0411-88255559', supplierEmail: 'sales@bjgaochang.com',
  beneficiaryBank: '中国建设银行大连庄河支行', bankAddress: '/', swiftCode: '', beneficiaryName: '大连市高昌机器制造有限公司', beneficiaryAccountNo: '21201502500053005430',
  paymentTerms: '签订合同后支付30%预付款，提货前付清剩余70%尾款，款项到账后发货。',
  deliveryTime: '付款之日起60天。',
  priceBasis: '报价默认含13%增值税，不含运费，设备采用裸装方式。', note: '', logo: '/gaochang-logo.png'
};

const bellaexChineseProfile: CompanyProfile = {
  supplierName: '倍勒（宁波）智能装备有限公司', supplierContact: '销售负责人', supplierTel: '18600061117', supplierEmail: '',
  beneficiaryBank: '宁波银行明州支行营业部', bankAddress: '/', swiftCode: '', beneficiaryName: '倍勒（宁波）智能装备有限公司', beneficiaryAccountNo: '86021110000797283',
  paymentTerms: '签订合同后10日内支付30%预付款，交货日期前10日内支付剩余70%尾款。',
  deliveryTime: '合同生效并收到预付款后70天内。',
  priceBasis: '合同价款包含13%增值税及到黑河的运费，设备采用出口木箱包装。', note: '', logo: '/bellaex-logo.png'
};

export const defaultCompanyProfiles: Record<CompanyBrand, CompanyProfile> = {
  bellaex: bellaexProfile,
  gaochang: gaochangProfile
};

// Kept for callers that need the historical BellaEx fallback.
export const defaultCompanyProfile = defaultCompanyProfiles.bellaex;

type StoredProfiles = Partial<Record<CompanyBrand, Partial<CompanyProfile>>>;

const file = dataPath('company-profile.json');
const brandOf = (value: unknown): CompanyBrand => value === 'gaochang' ? 'gaochang' : 'bellaex';
const isStoredProfiles = (value: unknown): value is StoredProfiles => Boolean(value && typeof value === 'object' && ('bellaex' in value || 'gaochang' in value));

export function defaultCompanyProfileForBrand(brand: CompanyBrand, language: CompanyLanguage = 'en-US'): CompanyProfile {
  if (language === 'zh-CN') return { ...(brand === 'gaochang' ? gaochangProfile : bellaexChineseProfile) };
  return { ...defaultCompanyProfiles[brand] };
}

export async function getCompanyProfile(brand: CompanyBrand = 'bellaex', language: CompanyLanguage = 'en-US'): Promise<CompanyProfile> {
  const stored = await readJsonFile<StoredProfiles | Partial<CompanyProfile>>(file, {});
  // Existing one-profile files are BellaEx settings from before brand separation.
  const saved = isStoredProfiles(stored) ? stored[brand] || {} : brand === 'bellaex' ? stored : {};
  // Chinese supplier templates are controlled presets. Existing one-language brand overrides
  // must not replace domestic contract details with an English profile.
  return language === 'zh-CN' ? defaultCompanyProfileForBrand(brand, language) : { ...defaultCompanyProfiles[brand], ...saved };
}
export async function saveCompanyProfile(input: Partial<CompanyProfile>, selectedBrand: CompanyBrand = 'bellaex') {
  const brand = brandOf(selectedBrand);
  const stored = await readJsonFile<StoredProfiles | Partial<CompanyProfile>>(file, {});
  const profiles: StoredProfiles = isStoredProfiles(stored) ? stored : { bellaex: stored };
  const profile = { ...(await getCompanyProfile(brand)), ...input };
  profiles[brand] = profile;
  await writeJsonFile(file, profiles);
  return profile;
}
