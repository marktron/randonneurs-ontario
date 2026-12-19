/**
 * River centre lines for the season map, from Natural Earth 1:10m rivers and
 * lake centerlines, with its North America supplement (public domain,
 * naturalearthdata.com). Simplified as the lakes are (Douglas-Peucker, 0.004°,
 * rounded to 4 decimals) and stored as encoded polylines (precision 5).
 *
 * `major` rivers are the waterway between the lakes and the Ottawa River,
 * drawn as water. The others are the larger rivers riders cross, drawn as a
 * thin line. The St. Lawrence below Cornwall is wide enough to be an outline
 * and lives in lakes.ts.
 */
import { decodePolyline } from '@/lib/route-geometry'
import type { LngLat } from './lakes'

export interface River {
  name: string
  /** Part of the Great Lakes waterway, or the Ottawa River. */
  major: boolean
  /** One or more lines of `[longitude, latitude]` points. */
  lines: LngLat[][]
}

const ENCODED: ReadonlyArray<[string, boolean, string[]]> = [
  [
    'Ottawa River',
    true,
    [
      'kl`bHbvn_NfEz@jp@nPvj@roAnlAnhM',
      'o{zaH~b``NzeDrxI~aJ~jMjnAj}FrlEfzFzm@vnCgpAroFoqAn`Bo{Asb@o~BjlBon@nrCjCjwI~sA~qGgbC~kJbo@~zOkvBr_Ij\\nuDjpE~aJjpOv`JzhEzm@vtEgw@naDojBryUkfT~tHgw@bfQnbA~vGkbBz{H{{HbhAo|CryAkRnzN{wJrtFkbGjdK{rOb_WooL~mD{lCnlFctJfuKwiCzzFgjDvoEcjE~wDc|FjlLoxYbaBkgBfpFklBr`As_D~lGwat@nZcbNvnC{vC_g@oaNf|@w{XnwCwwKfOwiWrpHctm@',
      'oc_cHbkkxMfaKrsNryAbqDvBvgIrb@zdB~gGzlCv_Cn|CkRjf@kcIjvBce@vy@ozDrrLRntBb_CfkFgpAb~@wo@obAo~BnAklBzlCrXrtAjiFj_Fr{J~rD~rDr]vnCrcBgr@vcF{cEvrK?v~JoeB~tC_{@jHwy@cmAs`AjiArDrhBfiBboE{kFjqBsyFz|E_kCfxGjdAndEgkAfzA{}GbmAwsCowCwy@{T{Ynn@oi@~wIni@~eHklBvoE{JvtEfxBzfKvjEjnF~eCzkAncHzaA~iFfxBz`D_b@rpH{rEnfD~k@',
      '_}{xG~scyMfTk~C~lLw~c@ffF_{JjxAs{E',
      'kftaH~s}vMrv@vkGv_HnnJzeDf}GrSfnB_b@zr@g|EoAsrBchAwwAnUvj@f|EnbAv_CrrGvmF~a@zuAbVjpE_`An{AsnD~f@omC_l@{mE_yF{cEgrJgtIcpB_kR{Jw_CntB{JzuA',
      'oscxGrqfwMbhFo{KzeD{lC~kEoAjwDo{A~qB{oDj{BogKfc@gcJ?_ji@',
      'kftaHfu}vM?g@~Hc|AjnAgkAzdBju@jsA_N~xAs~AjvBwLrfCfh@~mDspHs{@ozIw~@otBkoCczBw`@_kCroAwrAjoC_XruCguArq@{`Dk_AssIvzBchFbBw|A_kCgyDcoJgxBztDswQ',
      'ojbwGr_ktM?oA',
      'ojbwGr_ktMwLwzG~vBctJfuAgfAvcKgm@fuF{pAvuBccAjvB_tFnvAos@raHos@fzFsgEn{FcuBvaBwxCbkGccd@vcA{tDrq@gJjwD_lJfJshGcmAc|Fo}EogFg|@ooQjxAcqNn}@__DvkBksArwBkyHnoLwbNbcAsdDo_@krNwe@kxA{yIcqI{pAktCkdAstP_oKokl@slE__NgxBg`l@ogFg|Oc[ssDn_@_v^w~@slO_tAs_Df@_fC~eH_fRffAs~F~M_fHf}BkzJzuAwuB',
      'wv_aHrwzsMrNg{HkxA{}BspCox@snDgeDcjEssSsjA_kCckBc`@gdBcaB~RwdRsoFwcUgmEc{Ion@{vCj_AwmPb|AgwEfh@wlIfw@swBrtAoPnvA{kAogAknZbbDkoHfnG{tDjsA{dBbGciH__DosO',
    ],
  ],
  [
    'St. Lawrence River',
    true,
    ['s|sqGfk_gMwcAzo]r]~zEvkBnbFfgCnrMrzCvpGjbBbzLv~JvmZbbv@j{rArqOzzP'],
  ],
  ['Niagara River', true, ['ovcgG~fpaN~|Sg|@bsCvQfeDbwA~xAcB']],
  [
    'St. Clair River',
    true,
    ['wypeGnb`vNzrEgJzpKfpFvjOztDjgBvQz}BchAjqBkMvyJrjAvdMvlDnzInlFrwBzeDzuAnjL'],
  ],
  [
    'French River',
    false,
    ['wptxG~qkgNvsHbjc@nyBv~r@{`Df`Nrq@zkA~bG?r~Asb@bt@j_K~a@neo@zw@vnHbvDjyHnlFjlB'],
  ],
  [
    'Gatineau River',
    false,
    [
      '{sg|GvuunM_fCbt@k}Asq@wvDsgEobAgeDco@wcPkgBsvEoiEcmAojLox@ssNwjJ_zCbLs}DzcEcaBrXgxB{r@w|As~A{hEgbMobKcjTw~EcoEonEgsGklBcy@klGnbAg_Bkk@stKkoM{`I_mB_sIc`JovAj\\cdCrtFclDoKguA~a@rIbkB~~Cf{CogArhB_yFrjAscBngAsrLv~OkgGfuAo~Gj_Fo~BrD{iB_oAgeD{jIsyAsb@{pAfeD_rBsNk_Fr|BwwAwmAklGklLogAg^giB~z@onJvQg_BreAoAzyI',
      'gsg|GvuunMz_G{~DnfDseAvpLs`AnxE{bC~lBsNvqDjp@bbD~}Fb{Do_@bnHzbCvtEwuBvhFwo@jrg@zdB~uEbqNz_B~lB~bBkHfdBs|BbQ{yDz`DbmArhGsl@fiGguK~|DktC~|DwVj~MnwCj_Fc|AjzEwbDvpG~eCb_CvQf{Ck_AnvKo|MfuAon@~lLg|Oj}As~AbiCsg@',
    ],
  ],
  [
    'Grand River',
    false,
    [
      '{ftkG~g}hNvvDwkBzkAf@zeD~qB~iPraCjwIv_H~~MraCfxBnfDfbCrjK~}AbzB~qBsaCriDjpEzvCbGz|@roAvlDwwA_DvnCbaLkcDjMsjF~rD_iDb`@stAjuEnwCfzAo_@rcBojLjnAoeBrrBkz@zxGwLzbCnd@fdBnzDnoBnx@bkGv`@zzFs`AfaA{dBfw@gbHf`D_gEjlBgsGzh@ouN_yAk|DvzB{yIf|@ouNfw@khDr}D_`FrbTwbI~bB{eDjiA{lHswB_wQzr@_vEviHcdMn|CgnB',
    ],
  ],
  [
    'Madawaska River',
    false,
    [
      'wl~tGvvp~M{J{hEgoD_iIfJ{lCb_CgrEjkJ{iGbj@kdKbwAsgEwcAkjHcqDsmGfTw~JzxBoaI{r@wnCcyE_uC{^cuBni@cxCvmA{_B~qBgh@bcAwfBkk@ozDfwE{|OvwFka@~nAcuBoKsrGrb@_}D~oCs}IjWcgI~vG_cLneBcjJviCcyEfxBozInyGomMb[g{CkWwsMs|BomH~p@{gC~nFwlDzbH{bR{h@spCk{GwkLkMcpBb~@knAb[wzBoeGkdZw~@{fA_sDsb@ct@o}@keMk|S{iGsjPkf@sxDjdA{~IgaA{lHzJwiHcmA_l@kfJwG',
    ],
  ],
  [
    'Richelieu River',
    false,
    [
      'ohcrGrgp~L_mBchAw~EwiHsmBcy@o}JgEsiNstAkxKriDwjJwrAkhNvrAw`JglHo|M__DsrBkCo~BzpA_nDcj@c_HbG{hEkqBwtO{~DghYwQsdDos@otG_xD',
    ],
  ],
  [
    'Rideau River',
    false,
    [
      'ohntGje_mMnaDsb@~_AstArcB_XbkGztDvyT~u@~}KckL~sAg^baGrNbnC_{@fdBjf@ztDfvCzwO~h]zbHvdCreAjdAbe@fxBveEjjCr`AfdB{w@z|O_aCnlFsb@r{EbrAj_AvnCvlIbvIf_Lj}A~xArjK~uEneBrdDrwBfmJffAbVrvEknAjcNfEbrAcfBzc@{{HnqAo`B~gBoPnbFf|@feIjfJj|Dvy@vlDnjB~}FblNrePrvJ',
    ],
  ],
  [
    'Severn River',
    false,
    ['_ubpGnpfcNoqA_bE_tAgr@{c@fkAja@fxLs{@~p@_vEk\\_yAn}@co@zdBjMz|Ekz@n|MswGbaVv[jyH'],
  ],
  [
    'Thames River',
    false,
    [
      'ctiaGnclvNfm@_sD_So`BseA_jAskCouSckGsvTsvE{hJcqI_hG{cE_fH{eDcyOk|IkdUsjAwvI{mEgfF{oD_uMszCkiAjz@sxIwdC{nBgjDgwJgvCk{Bjk@_~F{bC{kAnUkrDgw@gkAgoDcV_~A~\\gsBo_EkgBk_AoeB~yCgnGfsBwtJswLjC{uArjA{fAbo@oyBooBktHr`A{`SgsBcdRbVk}Fcy@gdLc}C{hEgeD{vHclIsgJonOcfVo}E{zAkxA~u@wpGvhKcnCjnKwo@zoN_yAoA',
    ],
  ],
  [
    'Trent River',
    false,
    [
      '_bglGr}mxMkhDzxBsmGw`@_jKn_@chAzkAo}@~yCoi@bqNjrDj{GrDnqFgfAfYwgD{r@c`Er~A_eF_aC_kCoKshBjsA_q@~gBgTz}Bbj@neGvgIzjIzgMflR',
    ],
  ],
]

export const RIVERS: readonly River[] = ENCODED.map(([name, major, lines]) => ({
  name,
  major,
  lines: lines.map((line) => decodePolyline(line).map((p): LngLat => [p.lng, p.lat])),
}))
