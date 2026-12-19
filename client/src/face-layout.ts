// Local coordinates of the closed-mouth artwork, before mirroring.
// eye: centre x/y, half width, half height, inclination. Mouth follows the lip seam.
type Eye = [number,number,number,number,number];
export type FaceLayout = {
  height:number; skin:string; eyes:[Eye,Eye]; mouth:[number,number,number,number]; beard?:boolean;
};
export const layouts:Record<string,FaceLayout> = {
  wendy: {height:600,skin:"#fbb182",eyes:[[362,212,36,17,-15],[454,201,19,15,-12]],mouth:[436,286,26,-10]},
  joey: {height:600,skin:"#f9aa72",eyes:[[297,235,34,11,3],[413,228,30,11,-9]],mouth:[363,327,29,-3]},
  tracy: {height:607,skin:"#fbb184",eyes:[[342,212,39,14,-9],[448,204,22,13,-14]],mouth:[435,293,28,-9]},
  sean: {height:607,skin:"#fbab76",eyes:[[226,231,21,11,-13],[321,208,32,11,-10]],mouth:[281,306,25,-9]},
  luke: {height:597,skin:"#fba36a",eyes:[[351,154,32,8,1],[443,164,17,9,12]],mouth:[408,248,34,-2],beard:true},
  bella: {height:597,skin:"#faab77",eyes:[[328,218,40,16,-25],[430,183,22,16,-24]],mouth:[420,277,28,-18]},
  allen: {height:610,skin:"#fbaf7a",eyes:[[361,178,34,10,8],[453,195,16,10,19]],mouth:[409,283,30,3]},
  hugh: {height:610,skin:"#faa673",eyes:[[309,198,30,9,-20],[404,178,21,9,-12]],mouth:[402,280,32,-13],beard:true},
  jessie: {height:584,skin:"#f29961",eyes:[[321,173,39,14,8],[425,189,23,13,17]],mouth:[379,265,20,4]},
  susan: {height:584,skin:"#faae7e",eyes:[[330,201,38,12,16],[425,224,22,11,15]],mouth:[375,292,22,11]},
  lindsay: {height:606,skin:"#fbac77",eyes:[[394,198,36,13,12],[485,224,18,11,20]],mouth:[445,284,27,10]},
  gavin: {height:606,skin:"#f1a36c",eyes:[[351,160,28,8,3],[439,172,16,9,18]],mouth:[411,250,30,0],beard:true},
};
