/* Production integration: approved material, phase-continuous pitch control,
 * String identity octaves, and explicit Worklet disposal. */
/* Glass Thread material revision. One authored wavetable voice.
 * Main body: transformed phase-aligned microphone cycles, CC BY4.0.
 * Pàmies-Vilà2024 DOI10.5281/zenodo.10696680, human46.45–46.92s.
 * See material/README.md for exact provenance, transformations and limits.
 * Two quiet inharmonic material partials use independent sine-table phases.
 * Contact dynamics retained from V2; this revision changes tonal material.
 */
(function installGlassThreadV3(scope) {
  'use strict';
  const VERSION = 'glass-thread-v3-material-1-glide-1';
  const MATERIAL = [{"real":[0.0,-0.0,-0.130875013,0.224013346,-0.136890755,-0.088399267,0.008718537,-0.002160864,0.014210113,0.01005235,0.040910817,0.03639018,-0.00450379,0.024299944,0.00592556,-0.013493254,-0.004796592,0.003774339,-0.004992342,-0.004548717,0.008454697,-0.0127874,0.007463155,-0.008179451,-0.000133908,0.000639629,-0.001950859,-0.000413572,0.009833093,-0.012946958,0.00753557,-0.001856226,0.000857826,0.002243636,-0.000205086,0.001330898,0.001401306,-0.000208817,-0.002200828,-0.000134521,0.003190173,0.001142269,-0.000780801,0.002119155,-0.003760905,0.003013705,-0.000612829,0.000372311,-0.001082949,0.000450979,0.0,-0.0,0.0,0.0,0.0,0.000627245,-0.001324151,0.0,-0.0,0.000571931,0.0,0.0,0.0,-0.0,0.000995143],"imag":[0.0,1.293711979,0.125720539,0.43776096,0.111278085,-0.014843303,-0.03240438,-0.052239968,-0.012496802,0.023122938,0.005004092,-0.005095861,-0.009627792,-0.011268693,-0.034723438,-0.025226244,0.002078373,0.002953617,0.002065592,0.001221156,-0.006051347,0.001690293,-0.008800769,0.007039317,0.001709524,0.005024264,-0.006370668,0.01204228,-0.010594727,0.00562688,-0.007911915,0.007734421,-0.005325142,0.00227667,-0.00139933,0.003113089,0.000408777,-0.001479999,0.00076732,0.003138807,-0.000680015,0.00096213,-0.001959492,2.4825e-05,0.002072774,-0.002075724,0.003069949,-0.002642113,0.004990958,-0.001047499,-0.0,-0.0,-0.0,-0.0,0.0,-0.000582066,0.000100628,-0.0,-0.0,-0.000571047,-0.0,0.0,-0.0,-0.0,-0.000756461]},{"real":[0.0,0.0,-0.162206444,0.186036565,-0.160689083,-0.09411001,0.015750433,0.007498197,0.023379642,-0.004802779,0.035896903,0.029369159,-0.000502695,0.022978567,0.02824744,0.001541302,-0.006046913,0.00298758,-0.002912355,-0.004633106,0.009121556,-0.007404692,0.01102394,-0.012137801,-0.001672195,-0.005437017,0.005088285,-0.012825053,0.01663508,-0.01085059,0.010164892,-0.007652694,0.005731493,-0.002236515,0.003214956,-0.003179499,0.0,0.0,0.000327789,-0.004315534,-0.001249107,-0.002160716,0.003113887,-0.001087682,-0.001701702,-0.003335362,-0.0,0.0037356,-0.005381687,0.002466536,-0.003749153,0.001314993,-0.001628572,0.0,-0.0,-0.000253115,0.0,0.0,-0.0,-2.915e-05,-0.0,0.000764641,0.0,0.0,-0.0],"imag":[0.0,1.28321233,0.127476647,0.464659107,0.117108517,-0.029083934,-0.03158077,-0.036332504,-0.004817161,0.018439556,0.010500807,0.00923672,-0.010529352,0.003295529,-0.023938027,-0.031408923,0.000300663,0.004324575,-0.002267219,-0.002231543,0.002853243,-0.012234758,0.008878456,-0.005910375,4.0228e-05,0.003070876,-0.003553477,0.002947563,0.005004286,-0.011370208,0.005981674,-0.000937197,0.001904873,0.001798915,-0.000305452,0.001156557,0.0,-0.0,-0.003192645,2.364e-05,0.001998433,0.001440925,-0.000200334,0.003023747,-0.008794437,0.006592117,-0.0,0.000621761,-0.003707798,0.001982671,-0.000139826,-0.001824825,0.000599085,-0.0,-0.0,0.000990006,-0.0,0.0,-0.0,0.00084007,-0.0,0.000462523,0.0,-0.0,-0.0]},{"real":[0.0,0.0,-0.151833215,0.165626372,-0.154920267,-0.097761755,0.017337415,-0.000220733,0.024235198,-0.00303371,0.029512675,0.030072412,-0.00545251,0.020219647,0.021061003,-0.004163616,-0.006618847,0.003618447,-0.003253275,-0.004992557,0.010235294,-0.009329313,0.01450231,-0.010459035,-0.00329846,-0.002530378,0.003292775,-0.006192948,0.012604766,-0.009865345,0.011708409,-0.007160958,0.006672276,-0.002336718,0.001447589,-0.001120047,0.001094772,0.002481191,-0.001870475,-0.003289903,0.000301446,-0.001548326,0.002889917,0.001668565,-0.003773357,0.005709453,-0.002733652,0.002152641,-0.003511264,0.00153587,-0.000542173,-0.000647137,0.000199847,-0.0,0.0,0.0,0.0,0.0,-0.0,0.000829298,-0.0,0.000131367,0.0,-0.000665594,0.000465367],"imag":[0.0,1.29900781,0.134651135,0.433434164,0.111615162,-0.030249617,-0.023944956,-0.02947829,-0.003167647,0.017684388,0.021913777,0.00914135,-0.009381405,-0.001452462,-0.029283254,-0.028016207,0.001400274,0.003152831,-0.00247858,-0.002470158,0.000893093,-0.005221497,0.001997589,-0.004880733,7.0362e-05,0.004624222,-0.005169323,0.000940668,-0.001176492,-0.002991383,0.002448422,0.00275711,0.000407501,0.002520675,-0.000531343,0.003923014,0.002441469,-0.000184434,-0.001470735,-0.000979862,0.004018199,5.5492e-05,-0.000977099,0.00197991,-0.002737938,0.004747432,-0.000623444,-0.001386663,0.000309318,-0.001766028,0.001926794,-0.001710034,0.000913409,-0.0,-0.0,-0.0,-0.0,-0.0,-0.0,-0.000298567,-0.0,-0.001356924,-0.0,-0.001174363,0.001475172]},{"real":[0.0,-0.0,-0.129198178,0.213972519,-0.128838978,-0.109099878,0.015602547,-0.025220135,0.024457281,0.004334668,0.041731637,0.039405692,-0.00641513,0.018574088,0.010645058,-0.012981998,-0.007941271,0.002260431,-0.00511385,-0.004910414,0.011942421,-0.014421951,0.015804081,-0.012799545,-0.003203298,-0.002078102,0.001251091,-0.002511983,0.010770615,-0.009430887,0.012230075,-0.004036951,0.005046637,0.002654651,-2.673e-06,0.001976983,0.000789405,0.0,-0.002917273,-0.005066199,0.003246306,-0.002910095,0.002005277,0.002453921,-0.009401896,0.003752956,-0.001455103,0.0,-0.001684508,0.00093321,0.001104786,-0.001547267,0.001770266,-0.000978462,0.0,0.0,0.0,0.0,0.0,-0.0,0.0,-0.0,0.0,-0.000841232,0.00092761],"imag":[0.0,1.29036588,0.125429571,0.444818785,0.135844861,-0.01013945,-0.030206094,-0.028739074,-0.005838606,0.014590229,0.011752515,0.002999456,-0.004453835,-0.012265533,-0.040368769,-0.02355492,0.005406132,0.003189463,5.393e-06,-0.001651581,-0.005405795,-0.000140649,-0.001492284,-0.001284135,0.001416645,0.00491659,-0.005438581,0.001745777,-0.00389188,0.001744546,-0.002861729,0.004751755,-0.003970705,0.004094437,-0.002051826,0.004400768,-0.002134008,-0.0,-0.001162542,0.003901438,0.002259354,0.002427238,-0.004385335,0.002130894,-0.004926597,0.006526871,0.000710315,-0.0,0.003082697,-0.00272213,0.002051493,0.000185126,0.000747556,0.000115681,0.0,-0.0,-0.0,-0.0,-0.0,-0.0,-0.0,-0.0,-0.0,0.000367401,-0.000523031]},{"real":[0.0,0.0,-0.110552526,0.249546797,-0.142311103,-0.107503443,0.006485671,-0.022706339,0.034230896,0.005767251,0.036536594,0.036789862,-0.005490628,0.016443805,-0.00065444,-0.018628592,-0.009261565,0.005142382,-0.003613874,-0.007564753,0.007852227,-0.014015043,0.017344351,-0.01379496,-0.001140588,-0.002627407,-0.000535056,0.002745194,0.008660569,-0.005894741,0.010601957,-0.00212754,0.00133207,0.002672707,-0.002347081,0.003400908,-0.001918266,0.000376878,-0.00319544,-0.000330181,0.002566677,0.002466635,-0.001604806,0.004934428,-0.010592449,0.010046383,-0.001206922,0.000598498,-0.000816589,-0.0,0.003762523,-0.002907862,0.001969081,-0.000897081,-0.000100281,0.001336076,-0.0,-0.0,0.0,-0.000821358,0.000970154,-0.001026294,0.000692372,-0.000339632,0.0],"imag":[0.0,1.284855207,0.186819075,0.413249694,0.161129497,-0.007484988,-0.032978326,-0.014941893,0.005568342,0.009429877,0.00521348,-0.006363057,-0.004028966,-0.019245993,-0.038400584,-0.020365763,0.008656265,0.005227362,0.002848161,0.000127292,-0.008681795,0.004979787,-0.008455174,0.00107583,0.000121658,0.005916121,-0.005099457,0.004099398,-0.007916516,0.005611504,-0.00802915,0.005798076,-0.005603606,0.003088341,-0.001340706,0.001751589,-0.000281673,0.000760607,0.001975836,0.006899607,0.000728146,0.003307747,-0.003674015,-0.000180617,0.006027587,-0.001005178,0.003397095,-0.004122553,0.004946705,-0.0,0.000329407,0.000655519,0.00054825,-0.000417591,0.001042022,-0.001128727,-0.0,-0.0,-0.0,-0.000219949,0.00028331,1.4634e-05,-0.00026343,0.000992241,-0.0]},{"real":[0.0,0.0,-0.075341323,0.335275493,-0.084429089,-0.107269841,-0.00797078,-0.018924974,0.045920845,0.017270494,0.038275636,0.017837829,-0.008997467,-0.00751285,-0.02801369,-0.027803852,0.003111155,0.008090397,0.000454531,-0.001197522,-0.007057373,0.004260527,-0.00878831,-0.001064688,0.001749854,0.006454669,-0.003637843,0.004905801,-0.008631616,0.006725685,-0.009965946,0.004567135,-0.006335552,0.000172483,0.0,2.765e-06,7.1139e-05,0.0,0.001963872,0.003291775,-0.003379206,-0.000626236,0.0,-0.004444532,0.006289003,-0.004249034,-0.001292823,0.002329205,-0.00261424,0.001112646,-0.000655015,-0.001588586,0.001401696,-0.000832001,-3.449e-06,0.0,0.0,0.0,-0.000654062,0.000359527,-4.7227e-05,0.0,-0.0,0.0,0.0],"imag":[0.0,1.273401291,0.203512152,0.391508977,0.187418157,0.023921265,-0.030877589,0.002212771,-0.00791161,0.00458611,-0.012201139,-0.031765387,0.000367709,-0.026704407,-0.017720239,0.010803953,0.012439879,-0.004746246,0.002450698,0.006583831,-0.008615878,0.01489959,-0.011672881,0.012416825,0.000363563,0.001199773,0.003029109,-0.001942862,-0.001563446,0.001430823,-0.003147022,-0.001441143,0.003667561,-0.004045699,0.0,-0.002944021,-0.001622115,0.0,-0.0023096,-0.004479162,-0.000478209,-0.00050981,0.0,0.000913157,-0.006079176,0.003527193,-0.001400963,0.000766528,-0.000558098,-0.000906304,0.00090868,-0.001733438,0.001091163,-0.000493546,0.000794824,-0.0,-0.0,-0.0,0.000469,-0.000652796,0.000833072,-0.0,-0.0,-0.0,0.0]},{"real":[0.0,0.0,-0.112680213,0.338458099,-0.090029114,-0.109923948,-0.009532639,-0.004126107,0.050655024,0.028405648,0.033442016,0.014208638,-0.018090045,-0.009472566,-0.025792832,-0.031798355,0.004021619,0.014695338,-0.000561806,-0.001774445,-0.008347527,0.00372408,-0.006165767,-0.004781304,0.001269297,0.006166892,-0.00498103,0.00599551,-0.007594496,0.00809416,-0.010949089,0.003486913,-0.005680174,0.001614894,0.000782063,-0.000354275,-0.000186305,0.000132533,0.001775956,0.003627552,-0.005877087,0.001993294,-0.001200416,-0.003422196,0.010605477,-0.009374997,0.001354623,-0.000152528,0.00170692,-0.000462637,-0.000733302,-0.001131563,0.0,0.000178351,-0.00089418,0.001195018,-0.001087584,0.0,-0.000774593,0.000539645,0.0,0.000693301,0.001176735,-0.001889669,0.00220065],"imag":[0.0,1.266606201,0.220771365,0.381739036,0.200376868,0.028409061,-0.03057962,-0.00149493,-0.00458294,0.017815094,-0.013469734,-0.034537853,-0.002767188,-0.027818522,-0.014771053,0.01414982,0.01156332,-0.006963476,0.005343089,0.004124532,-0.007112944,0.015041406,-0.011489417,0.011154603,-0.000274134,0.001549282,0.004515441,-0.002208296,-0.001138807,0.00236556,-0.005791714,6.212e-05,0.00113928,-0.004345992,0.000583905,-0.005057122,-0.002320254,0.002061136,-0.001582402,-0.004432355,-0.001376469,-0.002486518,0.002373624,-0.001570988,-0.005645426,0.00275278,-0.004274894,0.004559479,-0.005774471,0.001096827,0.000605861,-0.000672511,0.0,0.000838583,-0.000504354,0.000638105,0.000237784,-0.0,0.000976105,-0.001023219,-0.0,-0.000597271,-0.000636416,-4.5297e-05,0.000368936]},{"real":[0.0,0.0,-0.135820508,0.356786585,-0.069621669,-0.103821683,-0.008081476,0.018540501,0.049026809,0.042807366,0.027301819,0.007391421,-0.022481602,-0.016471649,-0.028930504,-0.029642525,0.006796945,0.011278644,0.004080925,-0.000874962,-0.010614762,0.007383652,-0.010449088,-0.006098216,0.000254674,0.005721614,-0.002759768,0.003694088,-0.00692776,0.004733282,-0.009801792,0.002689973,-0.004072033,-0.001677396,0.002190497,-0.004371133,-0.000951463,0.000929514,0.001198431,-0.001475303,-0.006466153,0.000453056,-0.001535828,-0.002721702,0.003966386,-0.007235112,-0.002649853,0.004376041,-0.004708211,0.001975676,-0.001760033,-0.001015301,0.001726045,-0.000765591,0.0,0.001043081,-0.0,0.0,0.0,0.0,0.000922309,-0.0,0.002091406,-0.001417626,0.000759715],"imag":[0.0,1.258641002,0.240822323,0.36785427,0.213768421,0.033220662,-0.026218042,-0.003213089,-0.014245016,0.025169321,-0.015916164,-0.037330598,0.001394305,-0.024578587,-0.009752534,0.0205183,0.00774583,-0.015516126,0.007441218,0.005196771,-0.003232848,0.013147629,-0.007174079,0.014012344,-0.002053265,0.001113144,0.004752343,-0.005027486,0.000443376,-0.001659659,-0.001073234,-0.00050475,0.002841281,-0.003184715,-0.000318851,-0.002920791,-0.000414079,0.002276615,-0.002671112,-0.004162234,0.001725902,-0.002466771,0.002884851,0.001170311,-0.009239154,0.007755021,-0.002270978,0.002039557,-0.004863084,0.000285601,0.001365832,-0.000725637,0.000174425,0.000650662,-0.0,-0.000158318,-0.0,-0.0,-0.0,0.0,0.000135238,-0.0,0.000741382,-0.000462958,-0.00052921]},{"real":[0.0,0.0,-0.136710216,0.35195733,-0.075354334,-0.10425233,-0.006325252,0.028823085,0.041906581,0.049249865,0.033409313,0.00980556,-0.022668983,-0.014368594,-0.028969126,-0.035643231,0.006612267,0.011313498,0.006063704,0.00019146,-0.011378703,0.006471732,-0.009897505,-0.005021004,0.002284907,0.003521506,-0.003720131,0.004628814,-0.007421285,0.00361314,-0.005329864,0.000713544,-0.002526655,-0.001715553,0.002940714,-0.002727016,-0.001386871,0.000748418,0.002087606,0.000626349,-0.006013418,0.001521836,-0.002103816,-0.000906804,0.004631724,-0.008285121,-0.0,0.001560215,-0.002442056,0.0,-0.001826541,-0.0,0.001172856,-0.0,-0.000726677,0.002734719,-0.003336964,0.000868979,-0.000908551,0.000993777,0.0,0.0,0.001053815,-0.000672982,0.001066859],"imag":[0.0,1.256099673,0.256115219,0.368169179,0.215009169,0.02486269,-0.020686294,-0.008536847,-0.016166087,0.028321201,-0.012210779,-0.037503145,0.003048841,-0.023236711,-0.016317408,0.015087792,0.009126934,-0.010614272,0.009668757,0.006813171,-0.007494906,0.011188749,-0.005418256,0.014702794,-0.003880828,0.003451731,0.003193041,-0.005709706,0.001073346,-0.001178048,-0.000487396,-0.002296227,0.001534419,-0.002535692,0.000770386,-0.004014892,-0.002679054,0.000356731,-0.001766795,-0.005347854,0.001288092,-0.002657379,0.003474844,-0.000622083,-0.00257735,0.005623747,-0.0,0.002729196,-0.004179245,-0.0,0.000828715,-0.0,0.000553689,-0.0,0.000915319,-0.001393197,-0.000198726,-0.000313741,0.000510142,-0.001268025,-0.0,-0.0,0.000891647,0.000818666,-0.001018667]},{"real":[0.0,-0.0,-0.117182425,0.332111838,-0.080901062,-0.110027391,-0.004756962,0.040456937,0.030249564,0.056363785,0.02565865,0.006596914,-0.019766574,-0.011964002,-0.027028347,-0.038282881,0.006088384,0.008589233,0.003416397,-0.000732453,-0.010431817,0.0068505,-0.009697786,-0.001567887,0.004509753,0.002216736,-0.001733463,0.008121446,-0.008114979,0.005131837,-0.004170235,0.001500716,-0.004359183,-0.000149406,0.001152703,-0.001160674,0.000959044,0.001583637,0.00103835,0.003951555,-0.006790418,0.002614124,-0.001850376,-0.002683406,0.009340027,-0.009801632,0.000507099,0.000207007,0.000349418,0.000574582,-0.001738851,0.000718737,0.000206673,0.0,-0.000962168,0.003011057,-0.001819508,0.0,-0.000452199,0.00020917,0.000616858,-0.000307504,0.001000036,-0.0,0.0],"imag":[0.0,1.266678753,0.227430033,0.379420806,0.200683436,0.011821172,-0.017953907,-0.03673808,-0.013133332,0.03321817,-0.005953277,-0.03939922,0.004127446,-0.021875757,-0.018204402,0.012841785,0.008907856,-0.005448461,0.013536268,0.008229266,-0.012662862,0.011359101,-0.007325617,0.012418856,-0.003893006,0.002784326,0.000773262,-0.005762371,-0.000847882,0.002510451,-0.005601833,-0.001082685,-0.000902416,-0.001705208,-0.000366422,-0.00407816,-0.003506219,0.002042575,-0.000882963,-0.003121432,0.00070762,-0.004145768,0.004660748,-0.003557316,-0.001567563,0.002980817,-0.003310043,0.003790472,-0.006326978,0.001954224,-0.001030309,-0.00085758,0.00082682,-0.0,0.000468804,-0.000573432,0.00129032,-0.0,0.001519874,-0.001048918,0.001217433,-0.000774104,0.00135379,-0.0,-0.0]},{"real":[0.0,0.0,-0.122967599,0.316043404,-0.079807073,-0.121905064,-0.005541275,0.052326269,0.023026924,0.057608785,0.025223739,0.005156626,-0.018389696,-0.007406314,-0.01715517,-0.038475112,0.002038085,0.006859729,-0.005802386,-0.003418953,0.000273233,-0.000962773,-0.005246613,-0.008949281,0.00501671,7.0618e-05,-0.001334288,0.009536793,-0.005822945,0.00354126,-0.000233393,0.002505705,-0.002214584,0.00216626,0.0,0.001418431,0.001623052,-0.000624917,0.000745843,0.003817988,-0.004323252,0.003794046,-0.002698565,-0.000112234,0.007076501,-0.004491694,0.001496114,-0.000681054,0.004969499,0.0,-0.001498402,0.001464913,-0.000664705,-0.000581471,-0.0,0.000715915,-0.000348898,0.0,-0.000421918,0.0,0.0,0.0,-0.000945094,0.0,0.0],"imag":[0.0,1.259634595,0.198983437,0.426643648,0.194951699,-0.005751178,-0.016789799,-0.042004412,0.004924994,0.041069881,0.005233663,-0.038259767,-0.000725268,-0.02500243,-0.023402362,0.002787652,0.009073414,0.000622658,0.013163726,0.010816272,-0.01426364,0.010081045,-0.009015333,0.006568754,0.000396322,0.004702816,-0.002035823,6.1693e-05,-0.003837792,0.003735703,-0.005534182,-8.527e-06,-0.00290953,-0.000816674,-0.0,-0.003028973,-0.000753156,0.001115523,0.000571552,-0.000478314,-0.003658547,-0.001661956,0.000922353,-0.002766445,0.002409089,-0.004207372,-0.001821993,0.003288297,-0.003845683,-0.0,-0.000577193,-0.000939166,0.001576868,-0.000421038,-0.0,0.002317253,-0.001827774,-0.0,-0.000850232,-0.0,0.0,-0.0,0.00035211,-0.0,-0.0]},{"real":[0.0,0.0,-0.14575913,0.295569467,-0.111246839,-0.105464595,-0.007039015,0.056312768,0.014123209,0.04194788,0.021938644,0.012102641,-0.015290226,0.00454992,-0.004599554,-0.029560171,-0.002627641,0.005578964,-0.008684178,-0.007555166,0.007495676,-0.005556687,0.002107348,-0.007346038,0.001401186,-0.000696947,0.001806075,0.004963278,-0.001337156,0.002481008,0.001074976,0.001846783,-0.000156541,0.002212872,0.000156035,0.002746287,0.001164856,-0.001294635,-0.000484005,0.002355495,0.001609333,0.001360801,0.00038545,0.001118878,0.000963063,0.001277984,0.0012363,-0.002088538,0.003099694,-0.000719186,0.000358649,0.00083227,-0.000965291,0.0,0.0,-0.001128372,0.001171704,-0.00081044,0.0,0.0,0.0,0.0,-0.0,0.0,-0.001067012],"imag":[0.0,1.270002286,0.195045632,0.420504761,0.158179177,-0.020035661,-0.026892067,-0.037227289,0.010753946,0.041006593,0.004903874,-0.034191598,-0.00961834,-0.025519339,-0.027730397,-0.014227234,0.005998665,0.006444266,0.002924266,0.009043626,-0.007286053,0.006402473,-0.006991586,-0.003631975,0.00376023,0.001692604,-0.003144457,0.005121201,-0.005690669,0.004778149,-0.003301855,0.001899419,-0.002724638,0.000294471,0.001114487,-0.000451757,0.001222762,0.000289177,0.000929837,0.00198816,-0.004523256,0.002417185,-0.001501602,-0.000496983,0.003035974,-0.003064081,0.000862869,0.000594977,0.001900593,-3.2426e-05,-0.000658456,0.000970799,-0.00028673,0.0,0.0,0.000253302,0.000268392,-0.000231641,-0.0,0.0,-0.0,-0.0,-0.0,-0.0,0.001079449]}];
  const TABLE_SIZE = 4096;
  const BANK_LEVELS = Object.freeze([0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1]);
  const GLASS_PARTIALS = Object.freeze([1, 2, 3, 5, 7, 9, 13, 17]);
  const DEFAULTS = Object.freeze({
    // Provisional authored timescales, intentionally explicit for comparison.
    contactRise: 0.095,
    contactFall: 0.105,
    release: 0.060,
    energyAttack: 0.022,
    energyRelease: 0.120,
    memoryLimit: 0.750,
    edgeAmount: 0.60,
    gain: 0.140,
  });
  const tableCache = new Map();
  const glideCache = new Map();
  const moduleCache = new WeakMap();
  const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, finite(value)));

  function identity(who = '80806a5f70a0') {
    const a = parseInt(String(who).slice(0, 4), 16) || 0;
    const c = parseInt(String(who).slice(8, 12), 16) || 0;
    const tightness = ((c >> 5) & 31) / 31;
    return {
      tightness, toneBright: 0.22 + tightness * 0.78,
      octaveShift: [-2, -1, -1, 0, 0, 1, 1, 2][(c >> 10) & 7],
      detuneCents: ((((a >> 8) & 255) / 255) - 0.5) * 40,
    };
  }
  function actualHz(position, who) {
    const id = identity(who);
    return 41.2 * Math.pow(1046.5 / 41.2, clamp(position)) * Math.pow(2, id.octaveShift + id.detuneCents / 1200);
  }

  function makeBanks(sampleRate, frequency, tableSize = TABLE_SIZE) {
    const harmonics = Math.max(1, Math.min(64, Math.floor(0.40 * sampleRate / frequency)));
    const key = sampleRate + ':' + frequency + ':' + tableSize;
    if (tableCache.has(key)) return tableCache.get(key);
    const frames = MATERIAL.length;
    const mean = new Float64Array(harmonics + 1);
    for (let n=1;n<=harmonics;n++) for (const f of MATERIAL) mean[n] += Math.hypot(f.real[n]||0,f.imag[n]||0)/frames;
    const basis = [];
    for (let n=1;n<=harmonics;n++) {
      const co=new Float32Array(tableSize), si=new Float32Array(tableSize);
      for(let k=0;k<tableSize;k++){const a=2*Math.PI*n*k/tableSize;co[k]=Math.cos(a);si[k]=Math.sin(a);}
      basis[n]={co,si};
    }
    // Deliberately hollow, selective upper structure. These magnitudes are
    // authored, not measured force/pressure laws or an acoustic cello model.
    const targets={1:1,2:.09,3:.38,5:.43,7:.30,9:.22,13:.15,17:.11,23:.045,29:.022};
    const banks=[];
    for (const level of BANK_LEVELS) for (const f of MATERIAL) {
      const table=new Float32Array(tableSize);
      let power=0;
      for(let n=1;n<=harmonics;n++) {
        const re=f.real[n]||0, im=f.imag[n]||0, mag=Math.hypot(re,im);
        if(mag<1e-8 || mean[n]<1e-7)continue;
        const variation=Math.pow(Math.max(.4,Math.min(2.5,mag/mean[n])),1.2);
        const template=targets[n]??(.028*Math.pow(n,-.25)*Math.exp(-n/26));
        const opening=n<=2?1:Math.pow(.48+1.22*level, Math.min(1.35,.5+n/18));
        const a=template*variation*opening*Math.exp(-Math.pow(n*frequency/(sampleRate*.39),8));
        // Fundamental alignment happened at extraction. Preserve every other
        // measured relative phase; complex-wave interpolation never unwraps
        // angles through the wrong +/-pi branch.
        const ar=a*re/mag, ai=a*im/mag;
        power+=.5*a*a;
        const b=basis[n];
        for(let k=0;k<tableSize;k++)table[k]+=ar*b.co[k]+ai*b.si[k];
      }
      const norm=1/Math.sqrt(Math.max(power,1e-12));
      for(let k=0;k<tableSize;k++)table[k]*=norm;
      banks.push(table);
    }
    const sine=new Float32Array(TABLE_SIZE);
    for(let k=0;k<TABLE_SIZE;k++)sine[k]=Math.sin(2*Math.PI*k/TABLE_SIZE);
    const result={banks,harmonics,frames,sine};
    if(tableCache.size>=8)tableCache.delete(tableCache.keys().next().value);
    tableCache.set(key,result);
    return result;
  }

  function makeGlideBanks(sampleRate) {
    if (glideCache.has(sampleRate)) return glideCache.get(sampleRate);
    const bands = [];
    for (let harmonics = 64; harmonics >= 2; harmonics /= 2) {
      const ceiling = .40 * sampleRate / harmonics;
      const tableSize = Math.max(128, harmonics * 64);
      bands.push({ ceiling, ...makeBanks(sampleRate, ceiling, tableSize) });
    }
    // About 2.7MB at either common sample rate, shared during preparation.
    // Every table is prepared off the audio rendering thread.
    if (glideCache.size >= 2) glideCache.delete(glideCache.keys().next().value);
    glideCache.set(sampleRate, bands);
    return bands;
  }

  // Cubic periodic interpolation keeps table lookup images low without an
  // additional voice/filter. Harmonic content is limited at table generation.
  function lookup(table, phase) {
    const position = phase * table.length;
    const index = Math.floor(position);
    const t = position - index;
    const mask = table.length - 1;
    const a = table[(index - 1) & mask], b = table[index & mask];
    const c = table[(index + 1) & mask], d = table[(index + 2) & mask];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }

  function materialWave(banks, phase, i0, i1, tm, bm) {
    const a = lookup(banks[i0],phase)*(1-tm)+lookup(banks[i0+1],phase)*tm;
    const b = lookup(banks[i1],phase)*(1-tm)+lookup(banks[i1+1],phase)*tm;
    return a*(1-bm)+b*bm;
  }

  class Core {
    constructor(options = {}) {
      this.sampleRate = clamp(options.sampleRate || 44100, 8000, 192000);
      this.frequency = clamp(options.frequency || 220, 8, this.sampleRate * 0.20);
      this.frequencyTarget = this.frequency;
      this.frequencyLog = Math.log(this.frequency);
      this.pitchCoefficient = -Math.expm1(-1 / (this.sampleRate * .018));
      this.pitchMix = 0;
      this.gliding = false;
      this.glideTables = options.glideTables || null;
      this.parameters = { ...DEFAULTS, ...(options.parameters || {}) };
      for (const field of ['contactRise', 'contactFall', 'release', 'energyAttack', 'energyRelease']) this.parameters[field] = clamp(this.parameters[field], 0.005, 0.25);
      this.parameters.memoryLimit = clamp(this.parameters.memoryLimit, 0.1, 1.0);
      this.parameters.edgeAmount = clamp(this.parameters.edgeAmount, 0, 2.0);
      this.parameters.gain = clamp(this.parameters.gain, 0, 0.18);
      const tables = options.tables || makeBanks(this.sampleRate, this.frequency);
      this.banks = tables.banks;
      this.harmonics = tables.harmonics;
      this.materialFrames = tables.frames;
      this.sine = tables.sine;
      this.texture = 2.5;
      this.textureGoal = 2.5;
      this.textureDirection = 1;
      this.textureDistance = 0;
      this.nextTextureDistance = .035;
      this.textureSeed = 0x676c6173;
      this.modePhase0 = 0;
      this.modePhase1 = 0;
      this.modalLevel = clamp(options.parameters?.modalLevel ?? 1,0,1);
      const modeLimit = ratio => clamp((.43*this.sampleRate-ratio*this.frequency)/(.08*this.sampleRate));
      this.modeLimit0 = modeLimit(2.731);
      this.modeLimit1 = modeLimit(5.347);
      this.phase = 0;
      this.contact = 0; // Contact/grip state; not calibrated force.
      this.energy = 0; // Stored vibration in amplitude units, NOT joules.
      this.pressure = 0;
      this.gate = false;
      this.releaseAge = this.parameters.memoryLimit;
      this.frame = 0;
      this.events = [];
      this.eventIndex = 0;
      this.sequence = 0;
      this.lateEvents = 0;
      this.bankFrom = 0.08;
      this.bankTo = 0.08;
      this.bankCoordinate = 0.08;
      this.updateBankAtCycle = true;
      this.last = { edge: 0, bank: 0, amplitude: 0, sample: 0 };
    }

    schedule(event) {
      if (!event || !['start', 'pressure', 'release'].includes(event.type)) throw new TypeError('Expected start, pressure, or release');
      if (!Number.isFinite(Number(event.time)) || Number(event.time) < 0) throw new TypeError('Event time must be finite and nonnegative');
      if (event.frequency !== undefined && (!Number.isFinite(Number(event.frequency)) || Number(event.frequency) <= 0)) throw new TypeError('Frequency must be positive and finite');
      if (this.eventIndex) { this.events.splice(0, this.eventIndex); this.eventIndex = 0; }
      if (this.events.length >= 4096) throw new RangeError('Too many pending gesture events');
      this.events.push({
        type: event.type, frame: Math.round(Number(event.time) * this.sampleRate),
        pressure: event.pressure === undefined ? undefined : clamp(event.pressure),
        frequency: event.frequency === undefined ? undefined : clamp(event.frequency, 8, this.sampleRate * .20),
        sequence: this.sequence++,
      });
      this.events.sort((a, b) => a.frame - b.frame || a.sequence - b.sequence);
    }

    apply(event) {
      if (event.frame < this.frame) this.lateEvents += 1;
      if (event.frequency !== undefined && event.frequency !== this.frequencyTarget) {
        this.frequencyTarget = event.frequency;
        // Offline Core prepares lazily. Live voices receive these prebuilt
        // tables from createLive, so gesture events allocate no audio tables.
        if (!this.glideTables) this.glideTables = makeGlideBanks(this.sampleRate);
        this.gliding = true;
      }
      if (event.type === 'start') {
        this.gate = true;
        if (event.pressure !== undefined) this.pressure = event.pressure;
        this.releaseAge = 0;
      } else if (event.type === 'pressure') {
        if (event.pressure !== undefined) this.pressure = event.pressure;
      } else if (this.gate) {
        // Idempotent: duplicate pointer-up/lost-capture release cannot extend
        // the contact tail or reset its finite memory deadline.
        this.gate = false;
        this.releaseAge = 0;
      }
    }

    next() {
      while (this.eventIndex < this.events.length && this.events[this.eventIndex].frame <= this.frame) this.apply(this.events[this.eventIndex++]);
      if (this.gliding) {
        this.frequencyLog += this.pitchCoefficient * (Math.log(this.frequencyTarget) - this.frequencyLog);
        this.frequency = Math.exp(this.frequencyLog);
        this.pitchMix = Math.min(1, this.pitchMix + 1 / (this.sampleRate * .018));
        if (this.pitchMix < 1) {
          // Do not carry a rich low-pitch table above its safe support while
          // fading it out on the first upward glide.
          this.frequency = Math.min(this.frequency, .40 * this.sampleRate / this.harmonics);
          this.frequencyLog = Math.log(this.frequency);
        }
        this.modeLimit0 = clamp((.43 * this.sampleRate - 2.731 * this.frequency) / (.08 * this.sampleRate));
        this.modeLimit1 = clamp((.43 * this.sampleRate - 5.347 * this.frequency) / (.08 * this.sampleRate));
      }
      const target = this.gate ? this.pressure : 0;
      const increasing = target > this.contact;
      const tau = this.gate
        ? increasing ? this.parameters.contactRise * (1 + 0.70 * (1 - target)) : this.parameters.contactFall
        : this.parameters.release;
      const coefficient = -Math.expm1(-1 / (this.sampleRate * tau));
      this.contact += coefficient * (target - this.contact);
      if (!this.gate) {
        this.releaseAge += 1 / this.sampleRate;
        if (this.releaseAge >= this.parameters.memoryLimit) this.contact = 0;
      }
      if (this.contact < 1e-12) this.contact = 0;
      const energyDrive = this.gate ? Math.pow(this.contact, 0.72) : 0;
      const energyTau = this.gate ? this.parameters.energyAttack : this.parameters.energyRelease;
      this.energy += -Math.expm1(-1 / (this.sampleRate * energyTau)) * (energyDrive - this.energy);
      // Only silence below approximately -150dBFS resets the oscillator.
      // The contact memory deadline never truncates the stored vibration.
      if (energyDrive === 0 && this.energy < 1e-7) this.energy = 0;
      // This residual is algebraic, not an extra integrator or cyclic source.
      // Loading/unloading gestures briefly excite more of the SAME sparse
      // harmonic family; steady pressure has zero residual and settles.
      const edge = this.gate ? Math.abs(target - this.contact) : 0;
      const bankTarget = clamp(0.08 + 0.55 * this.contact + this.parameters.edgeAmount * edge);
      if (this.updateBankAtCycle) {
        this.bankFrom = this.bankCoordinate;
        this.bankTo = bankTarget;
        this.updateBankAtCycle = false;
      }
      // Interpolate over a fundamental cycle, with zero slope at its ends.
      // This is phase-synchronous de-click bookkeeping, not another contact
      // model or a free-running modulation source.
      const cycleMix = this.phase * this.phase * (3 - 2 * this.phase);
      const bank = this.bankFrom + (this.bankTo - this.bankFrom) * cycleMix;
      this.bankCoordinate = bank;
      // Authored travel proxy: material advances only under held contact.
      // Unequal distance intervals and small adjacent-frame moves avoid a
      // fixed ping-pong LFO. Seed/state are deterministic and survive re-bows.
      this.textureDistance += this.gate ? (.08+.22*this.contact+.55*edge)/this.sampleRate : 0;
      if(this.textureDistance>=this.nextTextureDistance) {
        const random=()=>{let z=this.textureSeed|0;z^=z<<13;z^=z>>>17;z^=z<<5;this.textureSeed=z>>>0;return this.textureSeed/4294967296;};
        const r=random();
        if(r<.22)this.textureDirection*=-1;
        let target=this.textureGoal+this.textureDirection*(.45+1.15*random());
        if(target<0){target=-target;this.textureDirection=1;}
        if(target>this.materialFrames-1){target=2*(this.materialFrames-1)-target;this.textureDirection=-1;}
        this.textureGoal=clamp(target,0,this.materialFrames-1);
        this.nextTextureDistance+=.025+.035*random();
      }
      this.texture+=-Math.expm1(-1/(this.sampleRate*.11))*(this.textureGoal-this.texture);
      const bp=bank*(BANK_LEVELS.length-1), lower=Math.min(BANK_LEVELS.length-2,Math.floor(bp)), bm=bp-lower;
      const ti=Math.min(this.materialFrames-2,Math.floor(this.texture)), tm=this.texture-ti;
      const i0=lower*this.materialFrames+ti, i1=i0+this.materialFrames;
      let wave = this.pitchMix === 1 ? 0 : materialWave(this.banks, this.phase, i0, i1, tm, bm);
      if (this.gliding) {
        const bands = this.glideTables;
        // Both neighbours have safe harmonic support at this actual pitch.
        // Move toward the next, sparser bank before reaching each ceiling.
        const coordinate = clamp(Math.log2(this.frequency / (.5 * bands[0].ceiling)), 0, bands.length - 1);
        const low = Math.floor(coordinate), high = Math.min(low + 1, bands.length - 1);
        const mix = coordinate - low;
        const a = materialWave(bands[low].banks, this.phase, i0, i1, tm, bm);
        const b = mix === 0 ? a : materialWave(bands[high].banks, this.phase, i0, i1, tm, bm);
        const adaptive = a * (1-mix) + b * mix;
        wave = this.pitchMix === 1 ? adaptive : wave + (adaptive - wave) * this.pitchMix;
      }
      const amplitude=this.parameters.gain*this.energy;
      // Quiet material modes, not a second note/pad or a chorus. Their phases
      // are continuous independently of body cycles. Ratios are authored.
      const m0=(.028*(.5+.5*this.contact)+.016*edge)*this.modeLimit0;
      const m1=(.011*(.7+.3*this.contact)+.006*edge)*this.modeLimit1;
      const glint=lookup(this.sine,this.modePhase0)*m0+lookup(this.sine,this.modePhase1)*m1;
      const sample=(wave+this.modalLevel*glint)*amplitude;
      this.modePhase0=(this.modePhase0+2.731*this.frequency/this.sampleRate)%1;
      this.modePhase1=(this.modePhase1+5.347*this.frequency/this.sampleRate)%1;
      this.phase += this.frequency / this.sampleRate;
      if (this.phase >= 1) { this.phase -= Math.floor(this.phase); this.updateBankAtCycle = true; }
      if (this.energy === 0) { this.phase = 0; this.modePhase0=0;this.modePhase1=0;this.updateBankAtCycle = true; }
      this.last.edge = edge;
      this.last.bank = bank;
      this.last.bankTarget = bankTarget;
      this.last.amplitude = amplitude;
      this.last.sample = sample;
      this.frame += 1;
      return sample;
    }

    process(output, startFrame = this.frame) {
      this.frame = startFrame;
      for (let i = 0; i < output.length; i++) output[i] = this.next();
      return output;
    }

    snapshot() {
      return {
        time: this.frame / this.sampleRate, frequency: this.frequency, frequencyTarget: this.frequencyTarget, pitchMix: this.pitchMix,
        pressure: this.pressure, contact: this.contact, energy: this.energy, held: this.gate,
        edge: this.last.edge, bank: this.last.bank, bankTarget: this.last.bankTarget, amplitude: this.last.amplitude,
        releaseAge: this.releaseAge, lateEvents: this.lateEvents, texture: this.texture, textureGoal: this.textureGoal,
      };
    }
  }

  function render(options = {}) {
    const sampleRate = clamp(options.sampleRate || 44100, 8000, 192000);
    const duration = finite(options.duration, 8);
    if (!(duration > 0 && duration <= 60)) throw new RangeError('Render duration must be 0..60 seconds');
    const core = new Core({ sampleRate, frequency: options.frequency || 220, parameters: options.parameters });
    for (const event of options.events || []) core.schedule(event);
    const samples = new Float32Array(Math.round(sampleRate * duration));
    const trace = [];
    const stride = Math.max(1, Math.round(sampleRate / clamp(options.trace?.rateHz || 200, 1, 1000)));
    for (let i = 0; i < samples.length; i++) {
      samples[i] = core.next();
      if (options.trace && i % stride === 0) trace.push(core.snapshot());
    }
    return { samples, ...(options.trace ? { trace } : {}), sampleRate, frequency: core.frequency, version: VERSION, finalState: core.snapshot() };
  }

  async function createLive(context, options = {}) {
    if (!context.audioWorklet) throw new Error('This local prototype requires AudioWorklet support');
    if (!moduleCache.has(context)) {
      const url = URL.createObjectURL(new Blob(['(' + installGlassThreadV3.toString() + ')(globalThis);'], { type: 'application/javascript' }));
      const ready = context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      moduleCache.set(context, ready);
    }
    await moduleCache.get(context);
    const node = new AudioWorkletNode(context, 'glass-thread-v3', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: {
        frequency: options.frequency || 220, parameters: options.parameters,
        // Prepare cycles off the audio rendering thread. The shared Core
        // receives the same Float32 banks used by offline rendering.
        tables: makeBanks(context.sampleRate, options.frequency || 220),
        glideTables: makeGlideBanks(context.sampleRate),
      },
    });
    node.port.onmessage = message => { if (options.onTrace) options.onTrace(message.data); };
    let disconnected = false;
    return {
      node,
      send(event) { if (!disconnected) node.port.postMessage({ ...event, time: event.time ?? context.currentTime }); },
      release() { if (!disconnected) node.port.postMessage({ type: 'release', time: context.currentTime }); },
      disconnect() { if (disconnected) return; disconnected = true; node.port.postMessage({ type: 'dispose' }); node.port.close(); node.disconnect(); },
    };
  }

  const api = { VERSION, DEFAULTS, GLASS_PARTIALS, Core, render, createLive, identity, actualHz, makeBanks, makeGlideBanks };
  scope.GlassThreadV3 = api;

  if (typeof scope.registerProcessor === 'function') {
    class GlassThreadProcessor extends AudioWorkletProcessor {
      constructor(options) {
        super();
        this.disposed = false;
        this.core = new Core({ sampleRate, ...(options.processorOptions || {}) });
        this.core.frame = currentFrame;
        this.nextReport = currentFrame;
        this.port.onmessage = message => {
          if (message.data?.type === 'dispose') { this.disposed = true; return; }
          try { this.core.schedule(message.data); }
          catch (error) { this.port.postMessage({ error: String(error) }); }
        };
      }
      process(_inputs, outputs) {
        if (this.disposed) return false;
        const output = outputs[0]?.[0];
        if (!output) return true;
        this.core.process(output, currentFrame);
        if (currentFrame >= this.nextReport) {
          this.port.postMessage(this.core.snapshot());
          this.nextReport = currentFrame + Math.round(sampleRate / 10);
        }
        return true;
      }
    }
    scope.registerProcessor('glass-thread-v3', GlassThreadProcessor);
  }
})(globalThis);
