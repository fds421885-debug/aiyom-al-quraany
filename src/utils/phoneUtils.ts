export interface CountryDialInfo {
  iso: string;
  nameAr: string;
  nameEn: string;
  dialCode: string; // digits only, e.g. '966'
  hasTrunkZero?: boolean;
  minLen?: number; // national digits (without trunk 0)
  maxLen?: number;
}

// Complete ITU / UN country & territory calling codes (~240 entries), ordered with Arab/Gulf countries first then alphabetical Arabic
export const WORLD_COUNTRIES: CountryDialInfo[] = [
  { iso: 'SA', nameAr: 'السعودية', nameEn: 'Saudi Arabia', dialCode: '966', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'AE', nameAr: 'الإمارات', nameEn: 'UAE', dialCode: '971', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'KW', nameAr: 'الكويت', nameEn: 'Kuwait', dialCode: '965', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'QA', nameAr: 'قطر', nameEn: 'Qatar', dialCode: '974', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'BH', nameAr: 'البحرين', nameEn: 'Bahrain', dialCode: '973', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'OM', nameAr: 'عُمان', nameEn: 'Oman', dialCode: '968', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'YE', nameAr: 'اليمن', nameEn: 'Yemen', dialCode: '967', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'EG', nameAr: 'مصر', nameEn: 'Egypt', dialCode: '20', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'JO', nameAr: 'الأردن', nameEn: 'Jordan', dialCode: '962', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'PS', nameAr: 'فلسطين', nameEn: 'Palestine', dialCode: '970', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'SY', nameAr: 'سوريا', nameEn: 'Syria', dialCode: '963', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'LB', nameAr: 'لبنان', nameEn: 'Lebanon', dialCode: '961', hasTrunkZero: true, minLen: 7, maxLen: 8 },
  { iso: 'IQ', nameAr: 'العراق', nameEn: 'Iraq', dialCode: '964', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'SD', nameAr: 'السودان', nameEn: 'Sudan', dialCode: '249', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'LY', nameAr: 'ليبيا', nameEn: 'Libya', dialCode: '218', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'TN', nameAr: 'تونس', nameEn: 'Tunisia', dialCode: '216', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'DZ', nameAr: 'الجزائر', nameEn: 'Algeria', dialCode: '213', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'MA', nameAr: 'المغرب', nameEn: 'Morocco', dialCode: '212', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'MR', nameAr: 'موريتانيا', nameEn: 'Mauritania', dialCode: '222', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'SO', nameAr: 'الصومال', nameEn: 'Somalia', dialCode: '252', hasTrunkZero: true, minLen: 8, maxLen: 9 },
  { iso: 'DJ', nameAr: 'جيبوتي', nameEn: 'Djibouti', dialCode: '253', hasTrunkZero: false, minLen: 8, maxLen: 8 },
  { iso: 'KM', nameAr: 'جزر القمر', nameEn: 'Comoros', dialCode: '269', hasTrunkZero: false, minLen: 7, maxLen: 7 },
  { iso: 'TR', nameAr: 'تركيا', nameEn: 'Turkey', dialCode: '90', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'PK', nameAr: 'باكستان', nameEn: 'Pakistan', dialCode: '92', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'IN', nameAr: 'الهند', nameEn: 'India', dialCode: '91', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'BD', nameAr: 'بنغلاديش', nameEn: 'Bangladesh', dialCode: '880', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'ID', nameAr: 'إندونيسيا', nameEn: 'Indonesia', dialCode: '62', hasTrunkZero: true, minLen: 9, maxLen: 12 },
  { iso: 'MY', nameAr: 'ماليزيا', nameEn: 'Malaysia', dialCode: '60', hasTrunkZero: true, minLen: 9, maxLen: 10 },
  { iso: 'GB', nameAr: 'المملكة المتحدة', nameEn: 'United Kingdom', dialCode: '44', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'US', nameAr: 'الولايات المتحدة', nameEn: 'United States', dialCode: '1', hasTrunkZero: false, minLen: 10, maxLen: 10 },
  { iso: 'CA', nameAr: 'كندا', nameEn: 'Canada', dialCode: '1', hasTrunkZero: false, minLen: 10, maxLen: 10 },
  { iso: 'FR', nameAr: 'فرنسا', nameEn: 'France', dialCode: '33', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'DE', nameAr: 'ألمانيا', nameEn: 'Germany', dialCode: '49', hasTrunkZero: true, minLen: 10, maxLen: 11 },
  { iso: 'ET', nameAr: 'إثيوبيا', nameEn: 'Ethiopia', dialCode: '251', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'NG', nameAr: 'نيجيريا', nameEn: 'Nigeria', dialCode: '234', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'PH', nameAr: 'الفلبين', nameEn: 'Philippines', dialCode: '63', hasTrunkZero: true, minLen: 10, maxLen: 10 },
  { iso: 'AF', nameAr: 'أفغانستان', nameEn: 'Afghanistan', dialCode: '93', hasTrunkZero: true, minLen: 9, maxLen: 9 },
  { iso: 'AL', nameAr: 'ألبانيا', nameEn: 'Albania', dialCode: '355', hasTrunkZero: true },
  { iso: 'AD', nameAr: 'أندورا', nameEn: 'Andorra', dialCode: '376' },
  { iso: 'AO', nameAr: 'أنغولا', nameEn: 'Angola', dialCode: '244' },
  { iso: 'AI', nameAr: 'أنغيلا', nameEn: 'Anguilla', dialCode: '1264' },
  { iso: 'AG', nameAr: 'أنتيغوا وباربودا', nameEn: 'Antigua & Barbuda', dialCode: '1268' },
  { iso: 'AR', nameAr: 'الأرجنتين', nameEn: 'Argentina', dialCode: '54', hasTrunkZero: true },
  { iso: 'AM', nameAr: 'أرمينيا', nameEn: 'Armenia', dialCode: '374', hasTrunkZero: true },
  { iso: 'AW', nameAr: 'أروبا', nameEn: 'Aruba', dialCode: '297' },
  { iso: 'AU', nameAr: 'أستراليا', nameEn: 'Australia', dialCode: '61', hasTrunkZero: true },
  { iso: 'AT', nameAr: 'النمسا', nameEn: 'Austria', dialCode: '43', hasTrunkZero: true },
  { iso: 'AZ', nameAr: 'أذربيجان', nameEn: 'Azerbaijan', dialCode: '994', hasTrunkZero: true },
  { iso: 'BS', nameAr: 'باهاماس', nameEn: 'Bahamas', dialCode: '1242' },
  { iso: 'BB', nameAr: 'باربادوس', nameEn: 'Barbados', dialCode: '1246' },
  { iso: 'BY', nameAr: 'بيلاروسيا', nameEn: 'Belarus', dialCode: '375', hasTrunkZero: true },
  { iso: 'BE', nameAr: 'بلجيكا', nameEn: 'Belgium', dialCode: '32', hasTrunkZero: true },
  { iso: 'BZ', nameAr: 'بليز', nameEn: 'Belize', dialCode: '501' },
  { iso: 'BJ', nameAr: 'بنين', nameEn: 'Benin', dialCode: '229' },
  { iso: 'BM', nameAr: 'برمودا', nameEn: 'Bermuda', dialCode: '1441' },
  { iso: 'BT', nameAr: 'بوتان', nameEn: 'Bhutan', dialCode: '975' },
  { iso: 'BO', nameAr: 'بوليفيا', nameEn: 'Bolivia', dialCode: '591' },
  { iso: 'BA', nameAr: 'البوسنة والهرسك', nameEn: 'Bosnia & Herzegovina', dialCode: '387', hasTrunkZero: true },
  { iso: 'BW', nameAr: 'بوتسوانا', nameEn: 'Botswana', dialCode: '267' },
  { iso: 'BR', nameAr: 'البرازيل', nameEn: 'Brazil', dialCode: '55', hasTrunkZero: true },
  { iso: 'VG', nameAr: 'جزر العذراء البريطانية', nameEn: 'British Virgin Islands', dialCode: '1284' },
  { iso: 'BN', nameAr: 'بروناي', nameEn: 'Brunei', dialCode: '673' },
  { iso: 'BG', nameAr: 'بلغاريا', nameEn: 'Bulgaria', dialCode: '359', hasTrunkZero: true },
  { iso: 'BF', nameAr: 'بوركينا فاسو', nameEn: 'Burkina Faso', dialCode: '226' },
  { iso: 'BI', nameAr: 'بوروندي', nameEn: 'Burundi', dialCode: '257' },
  { iso: 'KH', nameAr: 'كمبوديا', nameEn: 'Cambodia', dialCode: '855', hasTrunkZero: true },
  { iso: 'CM', nameAr: 'الكاميرون', nameEn: 'Cameroon', dialCode: '237' },
  { iso: 'CV', nameAr: 'الرأس الأخضر', nameEn: 'Cape Verde', dialCode: '238' },
  { iso: 'KY', nameAr: 'جزر كايمان', nameEn: 'Cayman Islands', dialCode: '1345' },
  { iso: 'CF', nameAr: 'جمهورية أفريقيا الوسطى', nameEn: 'Central African Republic', dialCode: '236' },
  { iso: 'TD', nameAr: 'تشاد', nameEn: 'Chad', dialCode: '235' },
  { iso: 'CL', nameAr: 'تشيلي', nameEn: 'Chile', dialCode: '56' },
  { iso: 'CN', nameAr: 'الصين', nameEn: 'China', dialCode: '86', hasTrunkZero: true },
  { iso: 'CO', nameAr: 'كولومبيا', nameEn: 'Colombia', dialCode: '57' },
  { iso: 'CG', nameAr: 'الكونغو', nameEn: 'Congo', dialCode: '242' },
  { iso: 'CD', nameAr: 'الكونغو الديمقراطية', nameEn: 'DR Congo', dialCode: '243', hasTrunkZero: true },
  { iso: 'CK', nameAr: 'جزر كوك', nameEn: 'Cook Islands', dialCode: '682' },
  { iso: 'CR', nameAr: 'كوستاريكا', nameEn: 'Costa Rica', dialCode: '506' },
  { iso: 'CI', nameAr: 'ساحل العاج', nameEn: 'Ivory Coast', dialCode: '225' },
  { iso: 'HR', nameAr: 'كرواتيا', nameEn: 'Croatia', dialCode: '385', hasTrunkZero: true },
  { iso: 'CU', nameAr: 'كوبا', nameEn: 'Cuba', dialCode: '53' },
  { iso: 'CW', nameAr: 'كوراساو', nameEn: 'Curacao', dialCode: '599' },
  { iso: 'CY', nameAr: 'قبرص', nameEn: 'Cyprus', dialCode: '357' },
  { iso: 'CZ', nameAr: 'التشيك', nameEn: 'Czechia', dialCode: '420' },
  { iso: 'DK', nameAr: 'الدنمارك', nameEn: 'Denmark', dialCode: '45' },
  { iso: 'DM', nameAr: 'دومينيكا', nameEn: 'Dominica', dialCode: '1767' },
  { iso: 'DO', nameAr: 'جمهورية الدومينيكان', nameEn: 'Dominican Republic', dialCode: '1809' },
  { iso: 'EC', nameAr: 'الإكوادور', nameEn: 'Ecuador', dialCode: '593', hasTrunkZero: true },
  { iso: 'SV', nameAr: 'السلفادور', nameEn: 'El Salvador', dialCode: '503' },
  { iso: 'GQ', nameAr: 'غينيا الاستوائية', nameEn: 'Equatorial Guinea', dialCode: '240' },
  { iso: 'ER', nameAr: 'إريتريا', nameEn: 'Eritrea', dialCode: '291', hasTrunkZero: true },
  { iso: 'EE', nameAr: 'إستونيا', nameEn: 'Estonia', dialCode: '372' },
  { iso: 'SZ', nameAr: 'إسواتيني', nameEn: 'Eswatini', dialCode: '268' },
  { iso: 'FK', nameAr: 'جزر فوكلاند', nameEn: 'Falkland Islands', dialCode: '500' },
  { iso: 'FO', nameAr: 'جزر فارو', nameEn: 'Faroe Islands', dialCode: '298' },
  { iso: 'FJ', nameAr: 'فيجي', nameEn: 'Fiji', dialCode: '679' },
  { iso: 'FI', nameAr: 'فنلندا', nameEn: 'Finland', dialCode: '358', hasTrunkZero: true },
  { iso: 'GF', nameAr: 'غويانا الفرنسية', nameEn: 'French Guiana', dialCode: '594' },
  { iso: 'PF', nameAr: 'بولينيزيا الفرنسية', nameEn: 'French Polynesia', dialCode: '689' },
  { iso: 'GA', nameAr: 'الغابون', nameEn: 'Gabon', dialCode: '241' },
  { iso: 'GM', nameAr: 'غامبيا', nameEn: 'Gambia', dialCode: '220' },
  { iso: 'GE', nameAr: 'جورجيا', nameEn: 'Georgia', dialCode: '995', hasTrunkZero: true },
  { iso: 'GH', nameAr: 'غانا', nameEn: 'Ghana', dialCode: '233', hasTrunkZero: true },
  { iso: 'GI', nameAr: 'جبل طارق', nameEn: 'Gibraltar', dialCode: '350' },
  { iso: 'GR', nameAr: 'اليونان', nameEn: 'Greece', dialCode: '30' },
  { iso: 'GL', nameAr: 'غرينلاند', nameEn: 'Greenland', dialCode: '299' },
  { iso: 'GD', nameAr: 'غرينادا', nameEn: 'Grenada', dialCode: '1473' },
  { iso: 'GP', nameAr: 'غوادلوب', nameEn: 'Guadeloupe', dialCode: '590' },
  { iso: 'GU', nameAr: 'غوام', nameEn: 'Guam', dialCode: '1671' },
  { iso: 'GT', nameAr: 'غواتيمالا', nameEn: 'Guatemala', dialCode: '502' },
  { iso: 'GN', nameAr: 'غينيا', nameEn: 'Guinea', dialCode: '224' },
  { iso: 'GW', nameAr: 'غينيا بيساو', nameEn: 'Guinea-Bissau', dialCode: '245' },
  { iso: 'GY', nameAr: 'غيانا', nameEn: 'Guyana', dialCode: '592' },
  { iso: 'HT', nameAr: 'هايتي', nameEn: 'Haiti', dialCode: '509' },
  { iso: 'HN', nameAr: 'هندوراس', nameEn: 'Honduras', dialCode: '504' },
  { iso: 'HK', nameAr: 'هونغ كونغ', nameEn: 'Hong Kong', dialCode: '852' },
  { iso: 'HU', nameAr: 'المجر', nameEn: 'Hungary', dialCode: '36', hasTrunkZero: true },
  { iso: 'IS', nameAr: 'آيسلندا', nameEn: 'Iceland', dialCode: '354' },
  { iso: 'IR', nameAr: 'إيران', nameEn: 'Iran', dialCode: '98', hasTrunkZero: true },
  { iso: 'IE', nameAr: 'أيرلندا', nameEn: 'Ireland', dialCode: '353', hasTrunkZero: true },
  { iso: 'IL', nameAr: 'إسرائيل (48)', nameEn: 'Israel', dialCode: '972', hasTrunkZero: true },
  { iso: 'IT', nameAr: 'إيطاليا', nameEn: 'Italy', dialCode: '39' },
  { iso: 'JM', nameAr: 'جامايكا', nameEn: 'Jamaica', dialCode: '1876' },
  { iso: 'JP', nameAr: 'اليابان', nameEn: 'Japan', dialCode: '81', hasTrunkZero: true },
  { iso: 'KZ', nameAr: 'كازاخستان', nameEn: 'Kazakhstan', dialCode: '7', hasTrunkZero: true },
  { iso: 'KE', nameAr: 'كينيا', nameEn: 'Kenya', dialCode: '254', hasTrunkZero: true },
  { iso: 'KI', nameAr: 'كيريباتي', nameEn: 'Kiribati', dialCode: '686' },
  { iso: 'KP', nameAr: 'كوريا الشمالية', nameEn: 'North Korea', dialCode: '850', hasTrunkZero: true },
  { iso: 'KR', nameAr: 'كوريا الجنوبية', nameEn: 'South Korea', dialCode: '82', hasTrunkZero: true },
  { iso: 'XK', nameAr: 'كوسوفو', nameEn: 'Kosovo', dialCode: '383', hasTrunkZero: true },
  { iso: 'KG', nameAr: 'قيرغيزستان', nameEn: 'Kyrgyzstan', dialCode: '996', hasTrunkZero: true },
  { iso: 'LA', nameAr: 'لاوس', nameEn: 'Laos', dialCode: '856', hasTrunkZero: true },
  { iso: 'LV', nameAr: 'لاتفيا', nameEn: 'Latvia', dialCode: '371' },
  { iso: 'LS', nameAr: 'ليسوتو', nameEn: 'Lesotho', dialCode: '266' },
  { iso: 'LR', nameAr: 'ليبيريا', nameEn: 'Liberia', dialCode: '231', hasTrunkZero: true },
  { iso: 'LI', nameAr: 'ليختنشتاين', nameEn: 'Liechtenstein', dialCode: '423' },
  { iso: 'LT', nameAr: 'ليتوانيا', nameEn: 'Lithuania', dialCode: '370', hasTrunkZero: true },
  { iso: 'LU', nameAr: 'لوكسمبورغ', nameEn: 'Luxembourg', dialCode: '352' },
  { iso: 'MO', nameAr: 'ماكاو', nameEn: 'Macau', dialCode: '853' },
  { iso: 'MG', nameAr: 'مدغشقر', nameEn: 'Madagascar', dialCode: '261', hasTrunkZero: true },
  { iso: 'MW', nameAr: 'مالاوي', nameEn: 'Malawi', dialCode: '265', hasTrunkZero: true },
  { iso: 'MV', nameAr: 'المالديف', nameEn: 'Maldives', dialCode: '960' },
  { iso: 'ML', nameAr: 'مالي', nameEn: 'Mali', dialCode: '223' },
  { iso: 'MT', nameAr: 'مالطا', nameEn: 'Malta', dialCode: '356' },
  { iso: 'MH', nameAr: 'جزر مارشال', nameEn: 'Marshall Islands', dialCode: '692' },
  { iso: 'MQ', nameAr: 'مارتينيك', nameEn: 'Martinique', dialCode: '596' },
  { iso: 'MU', nameAr: 'موريشيوس', nameEn: 'Mauritius', dialCode: '230' },
  { iso: 'YT', nameAr: 'مايوت', nameEn: 'Mayotte', dialCode: '262' },
  { iso: 'MX', nameAr: 'المكسيك', nameEn: 'Mexico', dialCode: '52' },
  { iso: 'FM', nameAr: 'ميكرونيزيا', nameEn: 'Micronesia', dialCode: '691' },
  { iso: 'MD', nameAr: 'مولدوفا', nameEn: 'Moldova', dialCode: '373', hasTrunkZero: true },
  { iso: 'MC', nameAr: 'موناكو', nameEn: 'Monaco', dialCode: '377' },
  { iso: 'MN', nameAr: 'منغوليا', nameEn: 'Mongolia', dialCode: '976', hasTrunkZero: true },
  { iso: 'ME', nameAr: 'الجبل الأسود', nameEn: 'Montenegro', dialCode: '382', hasTrunkZero: true },
  { iso: 'MS', nameAr: 'مونتسرات', nameEn: 'Montserrat', dialCode: '1664' },
  { iso: 'MZ', nameAr: 'موزمبيق', nameEn: 'Mozambique', dialCode: '258' },
  { iso: 'MM', nameAr: 'ميانمار', nameEn: 'Myanmar', dialCode: '95', hasTrunkZero: true },
  { iso: 'NA', nameAr: 'ناميبيا', nameEn: 'Namibia', dialCode: '264', hasTrunkZero: true },
  { iso: 'NR', nameAr: 'ناورو', nameEn: 'Nauru', dialCode: '674' },
  { iso: 'NP', nameAr: 'نيبال', nameEn: 'Nepal', dialCode: '977', hasTrunkZero: true },
  { iso: 'NL', nameAr: 'هولندا', nameEn: 'Netherlands', dialCode: '31', hasTrunkZero: true },
  { iso: 'NC', nameAr: 'كاليدونيا الجديدة', nameEn: 'New Caledonia', dialCode: '687' },
  { iso: 'NZ', nameAr: 'نيوزيلندا', nameEn: 'New Zealand', dialCode: '64', hasTrunkZero: true },
  { iso: 'NI', nameAr: 'نيكاراغوا', nameEn: 'Nicaragua', dialCode: '505' },
  { iso: 'NE', nameAr: 'النيجر', nameEn: 'Niger', dialCode: '227' },
  { iso: 'NU', nameAr: 'نيوي', nameEn: 'Niue', dialCode: '683' },
  { iso: 'MK', nameAr: 'مقدونيا الشمالية', nameEn: 'North Macedonia', dialCode: '389', hasTrunkZero: true },
  { iso: 'NO', nameAr: 'النرويج', nameEn: 'Norway', dialCode: '47' },
  { iso: 'PW', nameAr: 'بالاو', nameEn: 'Palau', dialCode: '680' },
  { iso: 'PA', nameAr: 'بنما', nameEn: 'Panama', dialCode: '507' },
  { iso: 'PG', nameAr: 'بابوا غينيا الجديدة', nameEn: 'Papua New Guinea', dialCode: '675' },
  { iso: 'PY', nameAr: 'باراغواي', nameEn: 'Paraguay', dialCode: '595', hasTrunkZero: true },
  { iso: 'PE', nameAr: 'بيرو', nameEn: 'Peru', dialCode: '51', hasTrunkZero: true },
  { iso: 'PL', nameAr: 'بولندا', nameEn: 'Poland', dialCode: '48' },
  { iso: 'PT', nameAr: 'البرتغال', nameEn: 'Portugal', dialCode: '351' },
  { iso: 'PR', nameAr: 'بورتوريكو', nameEn: 'Puerto Rico', dialCode: '1787' },
  { iso: 'RE', nameAr: 'لا ريونيون', nameEn: 'Reunion', dialCode: '262' },
  { iso: 'RO', nameAr: 'رومانيا', nameEn: 'Romania', dialCode: '40', hasTrunkZero: true },
  { iso: 'RU', nameAr: 'روسيا', nameEn: 'Russia', dialCode: '7', hasTrunkZero: true },
  { iso: 'RW', nameAr: 'رواندا', nameEn: 'Rwanda', dialCode: '250', hasTrunkZero: true },
  { iso: 'KN', nameAr: 'سانت كيتس ونيفيس', nameEn: 'Saint Kitts & Nevis', dialCode: '1869' },
  { iso: 'LC', nameAr: 'سانت لوسيا', nameEn: 'Saint Lucia', dialCode: '1758' },
  { iso: 'VC', nameAr: 'سانت فنسنت', nameEn: 'Saint Vincent', dialCode: '1784' },
  { iso: 'WS', nameAr: 'ساموا', nameEn: 'Samoa', dialCode: '685' },
  { iso: 'SM', nameAr: 'سان مارينو', nameEn: 'San Marino', dialCode: '378' },
  { iso: 'ST', nameAr: 'ساو تومي وبرينسيبي', nameEn: 'Sao Tome & Principe', dialCode: '239' },
  { iso: 'SN', nameAr: 'السنغال', nameEn: 'Senegal', dialCode: '221' },
  { iso: 'RS', nameAr: 'صربيا', nameEn: 'Serbia', dialCode: '381', hasTrunkZero: true },
  { iso: 'SC', nameAr: 'سيشل', nameEn: 'Seychelles', dialCode: '248' },
  { iso: 'SL', nameAr: 'سيراليون', nameEn: 'Sierra Leone', dialCode: '232', hasTrunkZero: true },
  { iso: 'SG', nameAr: 'سنغافورة', nameEn: 'Singapore', dialCode: '65' },
  { iso: 'SX', nameAr: 'سينت مارتن', nameEn: 'Sint Maarten', dialCode: '1721' },
  { iso: 'SK', nameAr: 'سلوفاكيا', nameEn: 'Slovakia', dialCode: '421', hasTrunkZero: true },
  { iso: 'SI', nameAr: 'سلوفينيا', nameEn: 'Slovenia', dialCode: '386', hasTrunkZero: true },
  { iso: 'SB', nameAr: 'جزر سليمان', nameEn: 'Solomon Islands', dialCode: '677' },
  { iso: 'ZA', nameAr: 'جنوب أفريقيا', nameEn: 'South Africa', dialCode: '27', hasTrunkZero: true },
  { iso: 'SS', nameAr: 'جنوب السودان', nameEn: 'South Sudan', dialCode: '211', hasTrunkZero: true },
  { iso: 'ES', nameAr: 'إسبانيا', nameEn: 'Spain', dialCode: '34' },
  { iso: 'LK', nameAr: 'سريلانكا', nameEn: 'Sri Lanka', dialCode: '94', hasTrunkZero: true },
  { iso: 'SR', nameAr: 'سورينام', nameEn: 'Suriname', dialCode: '597' },
  { iso: 'SE', nameAr: 'السويد', nameEn: 'Sweden', dialCode: '46', hasTrunkZero: true },
  { iso: 'CH', nameAr: 'سويسرا', nameEn: 'Switzerland', dialCode: '41', hasTrunkZero: true },
  { iso: 'TW', nameAr: 'تايوان', nameEn: 'Taiwan', dialCode: '886', hasTrunkZero: true },
  { iso: 'TJ', nameAr: 'طاجيكستان', nameEn: 'Tajikistan', dialCode: '992' },
  { iso: 'TZ', nameAr: 'تنزانيا', nameEn: 'Tanzania', dialCode: '255', hasTrunkZero: true },
  { iso: 'TH', nameAr: 'تايلاند', nameEn: 'Thailand', dialCode: '66', hasTrunkZero: true },
  { iso: 'TL', nameAr: 'تيمور الشرقية', nameEn: 'Timor-Leste', dialCode: '670' },
  { iso: 'TG', nameAr: 'توغو', nameEn: 'Togo', dialCode: '228' },
  { iso: 'TO', nameAr: 'تونغا', nameEn: 'Tonga', dialCode: '676' },
  { iso: 'TT', nameAr: 'ترينيداد وتوباغو', nameEn: 'Trinidad & Tobago', dialCode: '1868' },
  { iso: 'TM', nameAr: 'تركمانستان', nameEn: 'Turkmenistan', dialCode: '993', hasTrunkZero: true },
  { iso: 'TC', nameAr: 'جزر توركس وكايكوس', nameEn: 'Turks & Caicos', dialCode: '1649' },
  { iso: 'TV', nameAr: 'توفالو', nameEn: 'Tuvalu', dialCode: '688' },
  { iso: 'UG', nameAr: 'أوغندا', nameEn: 'Uganda', dialCode: '256', hasTrunkZero: true },
  { iso: 'UA', nameAr: 'أوكرانيا', nameEn: 'Ukraine', dialCode: '380', hasTrunkZero: true },
  { iso: 'UY', nameAr: 'أوروغواي', nameEn: 'Uruguay', dialCode: '598', hasTrunkZero: true },
  { iso: 'UZ', nameAr: 'أوزبكستان', nameEn: 'Uzbekistan', dialCode: '998', hasTrunkZero: true },
  { iso: 'VU', nameAr: 'فانواتو', nameEn: 'Vanuatu', dialCode: '678' },
  { iso: 'VA', nameAr: 'الفاتيكان', nameEn: 'Vatican City', dialCode: '379' },
  { iso: 'VE', nameAr: 'فنزويلا', nameEn: 'Venezuela', dialCode: '58', hasTrunkZero: true },
  { iso: 'VN', nameAr: 'فيتنام', nameEn: 'Vietnam', dialCode: '84', hasTrunkZero: true },
  { iso: 'VI', nameAr: 'جزر العذراء الأمريكية', nameEn: 'US Virgin Islands', dialCode: '1340' },
  { iso: 'ZM', nameAr: 'زامبيا', nameEn: 'Zambia', dialCode: '260', hasTrunkZero: true },
  { iso: 'ZW', nameAr: 'زيمبابوي', nameEn: 'Zimbabwe', dialCode: '263', hasTrunkZero: true },
];

const COUNTRY_BY_ISO = new Map(WORLD_COUNTRIES.map((c) => [c.iso, c]));

// Pre-sorted by dialCode length descending so longer codes (+1868, +966, +971) match before shorter ones (+1, +20, +7)
const COUNTRIES_BY_DIAL_DESC = [...WORLD_COUNTRIES].sort(
  (a, b) => b.dialCode.length - a.dialCode.length
);

export function toLatinDigits(raw: string | undefined | null): string {
  return (raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

export function getCountryByIso(iso: string | undefined | null): CountryDialInfo {
  return (iso && COUNTRY_BY_ISO.get(iso.toUpperCase())) || WORLD_COUNTRIES[0];
}

export function matchCountryFromInternationalDigits(digitsNoPlus: string): {
  country: CountryDialInfo;
  national: string;
} | null {
  for (const country of COUNTRIES_BY_DIAL_DESC) {
    if (digitsNoPlus.startsWith(country.dialCode)) {
      const rest = digitsNoPlus.slice(country.dialCode.length);
      const national = country.hasTrunkZero && rest.startsWith('0') ? rest.slice(1) : rest;
      if (
        national.length >= (country.minLen || 4) &&
        (!country.maxLen || national.length <= country.maxLen + 1)
      ) {
        return {
          country,
          national,
        };
      }
    }
  }
  return null;
}

/**
 * Infers the most likely country from a national phone pattern (without country code),
 * taking the currently selected country into account when prefixes overlap (e.g. SA 05 vs AE 05).
 */
export function inferCountryFromNationalPattern(
  digits: string,
  preferredIso = 'SA'
): CountryDialInfo {
  const preferred = getCountryByIso(preferredIso);

  // Saudi 05xxxxxxxx (10 digits) or 5xxxxxxxx (9 digits)
  if (/^05\d{8}$/.test(digits) || /^5[013456789]\d{7}$/.test(digits)) {
    if (preferredIso === 'AE' && /^0?5[024568]\d{7}$/.test(digits)) {
      return preferred;
    }
    if (preferredIso === 'PS' && /^0?5[69]\d{7}$/.test(digits)) {
      return preferred;
    }
    if (preferredIso === 'DZ' && /^0?5[456]\d{7}$/.test(digits)) {
      return preferred;
    }
    return getCountryByIso('SA');
  }

  // Turkey 05xxxxxxxxx (11 digits)
  if (/^05\d{9}$/.test(digits)) {
    return getCountryByIso('TR');
  }

  // Egypt 010/011/012/015 (11 digits) or 10/11/12/15 (10 digits)
  if (/^01[0125]\d{8}$/.test(digits) || /^1[0125]\d{8}$/.test(digits)) {
    return getCountryByIso('EG');
  }

  // Iraq 073..079 (11 digits) or 73..79 (10 digits)
  if (/^07[3-9]\d{8}$/.test(digits) || /^7[3-9]\d{8}$/.test(digits)) {
    return getCountryByIso('IQ');
  }

  // Jordan 077/078/079 (10 digits)
  if (/^07[789]\d{7}$/.test(digits)) {
    return getCountryByIso('JO');
  }

  // Yemen 70/71/73 (9 digits) or 070/071/073 (10 digits)
  if (/^0?7[013]\d{7}$/.test(digits)) {
    return getCountryByIso('YE');
  }
  if (/^0?7[78]\d{7}$/.test(digits)) {
    if (preferredIso === 'JO') return preferred;
    if (preferredIso === 'YE' || !digits.startsWith('0')) return getCountryByIso('YE');
  }

  // Morocco 06/07 (10 digits) vs Algeria 05/06/07
  if (/^06\d{8}$/.test(digits)) {
    return preferredIso === 'DZ' ? preferred : getCountryByIso('MA');
  }
  if (/^07[0-6]\d{7}$/.test(digits)) {
    return preferredIso === 'DZ' ? preferred : getCountryByIso('MA');
  }

  // Syria / Sudan / Libya 09... (10 digits)
  if (/^09[3-9]\d{7}$/.test(digits)) {
    if (preferredIso === 'SD' || preferredIso === 'LY') return preferred;
    return getCountryByIso('SY');
  }
  if (/^09[01269]\d{7}$/.test(digits)) {
    if (preferredIso === 'LY') return preferred;
    return getCountryByIso('SD');
  }

  // GCC 8-digit national numbers without trunk 0 (KW / QA / BH / OM / TN / MR)
  if (/^[2-9]\d{7}$/.test(digits)) {
    if (['KW', 'QA', 'BH', 'OM', 'TN', 'MR'].includes(preferredIso)) {
      return preferred;
    }
    if (/^[569]\d{7}$/.test(digits)) return getCountryByIso('KW');
    if (/^3\d{7}$/.test(digits)) return getCountryByIso('BH');
    if (/^7\d{7}$/.test(digits)) return getCountryByIso('OM');
  }

  // Partial typing starting with 05 -> keep GCC/Arab choices if already selected
  if ((digits.startsWith('05') || digits.startsWith('5')) && digits.length <= 10) {
    if (['SA', 'AE', 'PS', 'DZ', 'KW', 'QA', 'TR'].includes(preferredIso)) {
      return preferred;
    }
    return getCountryByIso('SA');
  }

  return preferred;
}

export interface DetectPhonePartsOptions {
  autoDetectCountry?: boolean;
}

export function detectPhoneParts(
  raw: string | undefined | null,
  fallbackIso = 'SA',
  options: DetectPhonePartsOptions = {}
): {
  country: CountryDialInfo;
  nationalDigits: string;
  e164: string;
} {
  const autoDetect = options.autoDetectCountry !== false;
  const cleaned = toLatinDigits(raw).replace(/[^\d+]/g, '').trim();
  const fallback = getCountryByIso(fallbackIso);
  if (!cleaned) {
    return { country: fallback, nationalDigits: '', e164: '' };
  }

  // Explicit international prefix (+... or 00...)
  if (cleaned.startsWith('+') || cleaned.startsWith('00')) {
    const digitsNoPlus = cleaned.startsWith('+')
      ? cleaned.slice(1).replace(/\D/g, '')
      : cleaned.slice(2).replace(/\D/g, '');
    if (!digitsNoPlus) return { country: fallback, nationalDigits: '', e164: '' };
    const matched = matchCountryFromInternationalDigits(digitsNoPlus);
    if (matched) {
      return {
        country: matched.country,
        nationalDigits: matched.national,
        e164: `+${matched.country.dialCode}${matched.national}`,
      };
    }
    // Partial prefix matching while user types +966... or +20...
    const partialCountry = COUNTRIES_BY_DIAL_DESC.find((c) => digitsNoPlus.startsWith(c.dialCode));
    if (partialCountry) {
      const rest = digitsNoPlus.slice(partialCountry.dialCode.length);
      const national =
        partialCountry.hasTrunkZero && rest.startsWith('0') ? rest.slice(1) : rest;
      return {
        country: partialCountry,
        nationalDigits: national,
        e164: national ? `+${partialCountry.dialCode}${national}` : '',
      };
    }
    return {
      country: fallback,
      nationalDigits: digitsNoPlus,
      e164: `+${digitsNoPlus}`,
    };
  }

  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return { country: fallback, nationalDigits: '', e164: '' };

  // Already contains a country code without '+' (e.g. 966501234567 or 201012345678)
  if (autoDetect && !digits.startsWith('0') && digits.length >= 10) {
    const matched = matchCountryFromInternationalDigits(digits);
    if (matched && matched.national.length >= (matched.country.minLen || 7)) {
      return {
        country: matched.country,
        nationalDigits: matched.national,
        e164: `+${matched.country.dialCode}${matched.national}`,
      };
    }
  }

  // National local format
  const inferred = autoDetect ? inferCountryFromNationalPattern(digits, fallbackIso) : fallback;
  const nationalDigits =
    inferred.hasTrunkZero !== false && digits.startsWith('0') ? digits.slice(1) : digits;

  if (!nationalDigits) {
    return { country: inferred, nationalDigits: '', e164: '' };
  }

  return {
    country: inferred,
    nationalDigits,
    e164: `+${inferred.dialCode}${nationalDigits}`,
  };
}

/**
 * Normalizes ANY entered local or international phone into E.164 international format
 * (e.g. '0501234567' -> '+966501234567', '+20 01012345678' -> '+201012345678').
 */
export function normalizeInternationalPhone(
  raw: string | undefined | null,
  fallbackIso = 'SA'
): string {
  const { e164 } = detectPhoneParts(raw, fallbackIso, { autoDetectCountry: true });
  return e164;
}

export function isCanonicalE164Phone(raw: string | undefined | null): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return true;
  if (!trimmed.startsWith('+')) return false;
  return normalizeInternationalPhone(trimmed, 'SA') === trimmed;
}

/**
 * Canonical digits-only key for deduplication and login lookup across local & E.164 formats.
 */
export function buildPhoneLookupKey(raw: string | undefined | null): string {
  const e164 = normalizeInternationalPhone(raw, 'SA');
  const digits = e164.replace(/\D/g, '');
  return digits.length >= 8 ? digits : '';
}

export function phonesMatch(
  a: string | undefined | null,
  b: string | undefined | null
): boolean {
  const ka = buildPhoneLookupKey(a);
  const kb = buildPhoneLookupKey(b);
  return Boolean(ka && kb && ka === kb);
}

export function isValidInternationalPhone(raw: string | undefined | null): boolean {
  const e164 = normalizeInternationalPhone(raw, 'SA');
  const digits = e164.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15;
}

export function buildWhatsAppHref(phone: string | undefined | null): string {
  const e164 = normalizeInternationalPhone(phone, 'SA');
  const digits = e164.replace(/\D/g, '');
  if (digits.length < 9) return '';
  return `https://wa.me/${digits}`;
}

export function buildTelHref(phone: string | undefined | null): string {
  const e164 = normalizeInternationalPhone(phone, 'SA');
  if (e164.replace(/\D/g, '').length < 9) return '';
  return `tel:${e164}`;
}
