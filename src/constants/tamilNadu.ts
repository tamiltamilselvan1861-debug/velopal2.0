export interface DistrictData {
  district: string;
  cities: string[];
  lat: number;
  lng: number;
}

export const TAMIL_NADU_DISTRICTS: DistrictData[] = [
  { district: 'Ariyalur', cities: ['Ariyalur', 'Jayankondam', 'Sendurai', 'Udayarpalayam'], lat: 11.1401, lng: 79.0786 },
  { district: 'Chengalpattu', cities: ['Chengalpattu', 'Tambaram', 'Pallavaram', 'Mahabalipuram', 'Maraimalai Nagar', 'Kelambakkam'], lat: 12.6921, lng: 79.9765 },
  { district: 'Chennai', cities: ['Anna Nagar', 'T. Nagar', 'Adyar', 'Velachery', 'Mylapore', 'Besant Nagar', 'Nungambakkam', 'OMR', 'ECR', 'Guindy', 'Porur'], lat: 13.0827, lng: 80.2707 },
  { district: 'Coimbatore', cities: ['Coimbatore', 'RS Puram', 'Gandhipuram', 'Peelamedu', 'Saibaba Colony', 'Pollachi', 'Mettupalayam'], lat: 11.0168, lng: 76.9558 },
  { district: 'Cuddalore', cities: ['Cuddalore', 'Chidambaram', 'Neyveli', 'Panruti', 'Vriddhachalam'], lat: 11.748, lng: 79.7714 },
  { district: 'Dharmapuri', cities: ['Dharmapuri', 'Harur', 'Palacode', 'Pennagaram'], lat: 12.1211, lng: 78.1582 },
  { district: 'Dindigul', cities: ['Dindigul', 'Kodaikanal', 'Palani', 'Oddanchatram', 'Nilakottai'], lat: 10.3673, lng: 77.9803 },
  { district: 'Erode', cities: ['Erode', 'Gobichettipalayam', 'Bhavani', 'Perundurai', 'Sathyamangalam'], lat: 11.341, lng: 77.7172 },
  { district: 'Kallakurichi', cities: ['Kallakurichi', 'Sankarapuram', 'Tirukoilur', 'Ulundurpet'], lat: 11.7384, lng: 78.9639 },
  { district: 'Kanchipuram', cities: ['Kanchipuram', 'Sriperumbudur', 'Walajabad', 'Uthiramerur'], lat: 12.8342, lng: 79.7036 },
  { district: 'Kanniyakumari', cities: ['Nagercoil', 'Kanyakumari', 'Marthandam', 'Colachel', 'Thuckalay'], lat: 8.0883, lng: 77.5385 },
  { district: 'Karur', cities: ['Karur', 'Kulithalai', 'Krishnarayapuram', 'Aravakurichi'], lat: 10.9601, lng: 78.0766 },
  { district: 'Krishnagiri', cities: ['Krishnagiri', 'Hosur', 'Denkanikottai', 'Pochampalli'], lat: 12.5186, lng: 78.2137 },
  { district: 'Madurai', cities: ['Madurai', 'Anna Nagar Madurai', 'KK Nagar Madurai', 'Thiruparankundram', 'Melur', 'Usilampatti'], lat: 9.9252, lng: 78.1198 },
  { district: 'Mayiladuthurai', cities: ['Mayiladuthurai', 'Sirkazhi', 'Tharangambadi', 'Kuthalam'], lat: 11.1018, lng: 79.652 },
  { district: 'Nagapattinam', cities: ['Nagapattinam', 'Velankanni', 'Vedaranyam', 'Kilvelur'], lat: 10.7672, lng: 79.8449 },
  { district: 'Namakkal', cities: ['Namakkal', 'Tiruchengode', 'Rasipuram', 'Paramathi Velur'], lat: 11.2189, lng: 78.1674 },
  { district: 'Nilgiris', cities: ['Ooty', 'Coonoor', 'Kotagiri', 'Gudalur'], lat: 11.4102, lng: 76.695 },
  { district: 'Perambalur', cities: ['Perambalur', 'Kunnam', 'Veppanthattai'], lat: 11.2342, lng: 78.882 },
  { district: 'Pudukkottai', cities: ['Pudukkottai', 'Aranthangi', 'Alangudi', 'Iluppur'], lat: 10.3833, lng: 78.8001 },
  { district: 'Ramanathapuram', cities: ['Ramanathapuram', 'Rameswaram', 'Paramakudi', 'Kilakarai'], lat: 9.3639, lng: 78.8395 },
  { district: 'Ranipet', cities: ['Ranipet', 'Arcot', 'Arakkonam', 'Walajapet'], lat: 12.9273, lng: 79.333 },
  { district: 'Salem', cities: ['Salem', 'Yercaud', 'Attur', 'Mettur', 'Omalur'], lat: 11.6643, lng: 78.146 },
  { district: 'Sivaganga', cities: ['Sivaganga', 'Karaikudi', 'Devakottai', 'Manamadurai'], lat: 9.8433, lng: 78.4809 },
  { district: 'Tenkasi', cities: ['Tenkasi', 'Courtallam', 'Shenkottai', 'Sankarankovil'], lat: 8.9594, lng: 77.3152 },
  { district: 'Thanjavur', cities: ['Thanjavur', 'Kumbakonam', 'Pattukkottai', 'Thiruvaiyaru'], lat: 10.787, lng: 79.1378 },
  { district: 'Theni', cities: ['Theni', 'Bodinayakanur', 'Periyakulam', 'Cumbum'], lat: 10.0104, lng: 77.4768 },
  { district: 'Thoothukudi', cities: ['Thoothukudi', 'Tiruchendur', 'Kovilpatti', 'Kayalpattinam'], lat: 8.7642, lng: 78.1348 },
  { district: 'Tiruchirappalli', cities: ['Trichy', 'Srirangam', 'Thillai Nagar', 'KK Nagar Trichy', 'Manapparai', 'Lalgudi'], lat: 10.7905, lng: 78.7047 },
  { district: 'Tirunelveli', cities: ['Tirunelveli', 'Palayamkottai', 'Ambasamudram', 'Nanguneri'], lat: 8.7139, lng: 77.7567 },
  { district: 'Tirupathur', cities: ['Tirupathur', 'Vaniyambadi', 'Ambur', 'Yelagiri'], lat: 12.495, lng: 78.5678 },
  { district: 'Tiruppur', cities: ['Tiruppur', 'Avinashi', 'Udumalaipettai', 'Dharapuram', 'Palladam'], lat: 11.1085, lng: 77.3411 },
  { district: 'Tiruvallur', cities: ['Tiruvallur', 'Avadi', 'Ambattur', 'Poonamallee', 'Tiruttani'], lat: 13.1438, lng: 79.9089 },
  { district: 'Tiruvannamalai', cities: ['Tiruvannamalai', 'Arni', 'Chengam', 'Polur'], lat: 12.2253, lng: 79.0747 },
  { district: 'Tiruvarur', cities: ['Tiruvarur', 'Mannargudi', 'Thiruthuraipoondi', 'Nannilam'], lat: 10.7725, lng: 79.6368 },
  { district: 'Vellore', cities: ['Vellore', 'Katpadi', 'Gudiyatham', 'Vellore Fort'], lat: 12.9165, lng: 79.1325 },
  { district: 'Viluppuram', cities: ['Viluppuram', 'Tindivanam', 'Gingee', 'Marakkanam'], lat: 11.9401, lng: 79.4861 },
  { district: 'Virudhunagar', cities: ['Virudhunagar', 'Sivakasi', 'Rajapalayam', 'Aruppukkottai', 'Sattur'], lat: 9.568, lng: 77.9624 },
];

export const ALL_TN_DISTRICT_NAMES = TAMIL_NADU_DISTRICTS.map((d) => d.district);

export function getCitiesForDistrict(district: string): string[] {
  const found = TAMIL_NADU_DISTRICTS.find((d) => d.district === district);
  return found ? found.cities : [];
}

export function getDistrictCoords(district: string): { lat: number; lng: number } {
  const found = TAMIL_NADU_DISTRICTS.find((d) => d.district === district);
  return found ? { lat: found.lat, lng: found.lng } : { lat: 13.0827, lng: 80.2707 };
}
