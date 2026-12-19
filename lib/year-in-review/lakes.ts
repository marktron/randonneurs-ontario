/**
 * Lake outlines for the season map: the Great Lakes region, clipped and
 * simplified from Natural Earth 1:10m lakes. Natural Earth is public domain
 * (naturalearthdata.com). Source file:
 * docs/plans/year-in-review-reference/lakes.geojson, in the same feature order.
 *
 * That file was clipped to a box (85.5°W, 46.5°N), which cut Lake Michigan
 * and Lake Superior off in straight lines on a map framed wider than the
 * box. Lake Superior, Lake Michigan, Whitefish Bay and the St. Marys River
 * are therefore whole here, taken from the same Natural Earth file
 * (ne_10m_lakes) and simplified as the others were (Douglas-Peucker,
 * 0.004°, rounded to 4 decimals). The lakes after the St. Marys River are
 * the other large ones a wide frame can reach, added the same way.
 *
 * The last entry, the St. Lawrence River below Cornwall, is not a lake in
 * Natural Earth: it is the head of the ocean outline (ne_10m_ocean), cut at
 * 66°W and 50.5°N, far east of any route so far.
 *
 * Each ring is an encoded polyline (precision 5, lossless for the 4-decimal
 * source) so the file stays small; rings are closed (first point repeated).
 * A polygon is its exterior ring followed by its holes.
 */
import { decodePolyline } from '@/lib/route-geometry'

/** A point as [longitude, latitude], the GeoJSON order. */
export type LngLat = [number, number]

export interface Lake {
  name: string
  /** One or more polygons, each `[exterior, ...holes]`. */
  polygons: LngLat[][][]
}

const ENCODED: ReadonlyArray<[string, string[][]]> = [
  [
    'Lake Erie',
    [
      [
        '{keaGniazNrvJnrCvqSfaAjjHvcAnoBoAbfB_hBfaAgyIzzAgoDni@sqEz}Bs}D~xAgzFnZwuGc`@_wG_|GsyU_v@swGbe@swGncCc|FjwDkpEr{E__DjnFcfB?{m@syAzm@ozSk{BwwPwnRsdXk`z@sg@gqCkMkzYw_Czm@g_GowMjtCzTvbDvlDntBv~@zc@koCct@wkBgsBccAczGgr@wqIwnCokDcdCofN{rYsjPkxUgeN{jb@{}BclXvQc|x@niEspa@flC_dIraCcsWfsBk}Kkk@sz\\ncC{ySni@wiR~u@ckG_yA_`FoFokDoqAjtH_eAn|f@sg@vqDcwAbmAzTj~RgsB~_AkvBg|@_vEsyFcfBkpEziBolA~Rc~@whA{pAs~FoeBw|A_}DcfG{~I{zA_rG_yFsb|@?gzFoxEc|UbiC_pMcfBwmKrXoiO_pCcnHnn@siNwj@_j_@zh@ocHrpCo}J{}BwpB{xBsvT{w@{gC{kAsmBw_Cs`A{uAbhAgdBznGokDbsHo~B~jC_mBz@clDgaAkpEnoGwkBcy@bzB_yFn}@svTf{CcgDbiCz^fjDbyE~jCns@riDgjDfsGsl@~mI{hEf~IjHrmBr{@~oCr{ErmGfpU~~C~mDvqIzfFffAr_Dn~GnsE~{BjmNjeCj`C~~CnfI~{BrvJruCr_D~dAfyDfgHbdHrpCj|I~~CvoEfxBziLn`LfbW~gGbyYruCjqGb~@n`GfoDfxGn`GzuUon@?smBcuB_SwvDknAk{Bkk@jjCfmE~uJvnCfpAz`DrkHrmLzf_@r{@zkK~gBb`EnfN~r{@bkBveEzr@rbJv_CzeD~a@b~E~iAj~Cf|@fnLjsUv|}@rng@vf~@jyCnyLbLbsCwwAz_GvkBrbEbL~nFggCnoVrDbkGfoDnzXjkErdNzw@fnGbL~lLbzGjqQcLfbHkbBrcGckGzsLwwAjuEwsCfqCcQfaAvdCgpAj`H{fK_eFbsMgYz{Czc@f{HoqArnDb`@vaGvmFbzQohCvoEbcAb_C_Nnx@sjAjWwVrmLcwAsmLrl@wrAw_Cg}Bg^swBk_AklQnx@orCcrAsfCsg@sqEoK_hL{`DbmAwt@rkH~p@feD{iGfiGc`@~lBr~Fv~@~xAbqDf^blI{kAbbIo}@vvDo{Kj~M_g@byJs|B~dK{fKzxQfm@z`I_|B~bQkyCjk@ocC{pAvVcqDocHkW{iBsq@owHgdGsjAkgB~MkqBclDwy@{}B_hB{r@skCnx@cgDw}Cgm@cnCbwA{O{yDwy@caBsmG{gCncCocCctEf|@_yAffAc{D{fAk_A~W{}BstAozSsgEo}Ew_Ck}FkqG~a@oP',
        'oyheGnv}`NwyJcbIolAsX{w@~u@olAjbG~a@bgI~xA_In{FfkAzcE{zFfOckB',
        'cd_`GrfnzN_`PkHve@zm@f~IjbBb{DvQn}@sjAs~A_oA',
        'ggy}FzfhwNo}@nd@khNn`BziGryFfaKsDrXku@{}BsdI',
      ],
    ],
  ],
  [
    'Lake Ontario',
    [
      [
        'kdjkGreroMr{@vrAbwFzkA~gGvoJbwAjdAcwAriDofDwwAvkBvsHb}C~yCfuF_vJzlCc[~pJgtDfxBby@zlCvGjeH{aAspCooBcQccAzc@wmAfxGvfGbiCf^zzAsiDzlHvjJvj@b_Cj_ArcLs~AfdL~MfnBruHj{L~dFblSz}BvmF~~CnxEzfKrwGw|AvmFr~AzfAfgCbrKjbBjcSvhA~dAblDzYnZzaAwe@fjDgm@ni@guAgm@ksAn|iAr~Frm`@{@nyGcwAjbGciHz}Lwe@fjDgaAz@_v@rzCktHf{dAbwAnoVgdBn|\\nxEnk{@~oC~sKzuAjaTvhFvbXriDb{b@f~Df~IfsBvyJz}B~sFczBvrKz@nh\\sg@joHc}CfgRw_CrkHgyDrgE_jFvLgmEoaDgjIsyKclNo{KoqKwaBolAkiAkvBovFc~@kbGkjHwhFkW{qCfm@wxMkkTgi`@k|DgzKofD_rBguAg}B_]{yIg~DcmKc`@wxC~M{bR_tAsrG{}BwmZwpB{fKbwAcvS_SocC_zCsgJwvDc|ZkhDsygAonEgeS_NgbCziBw{SgaAjz@gaAnfIkvBgoDvG_rBzfAs~AksAspMriDsmLrjAjeCjHvbDnqAcaB~gG_{OsDknFglCkqVn`BofD_tAg_G~jCrtA~MbzB{iBfdGjsFc}C~M{sGo}EsePjyMfiLve@giLbwA_SwGcfGw}CwhFgoDghTggCoaIs{@wsMknAni@we@z~DvwAvjOccAbjEfgCvbDfOvhAsrBbQ_yAsq@{iBgqC{w@zYo`B{`Ds|B_oKkvBwbDk|DgaA_qEo{Fbo@~}FzqCrxDjzEzfPox@~mI~sAf}L_nDg`DoiEwfB__Nc}CzcEnpSve@nvPvsCjdFfm@??{wEve@?vmAvfG{@ncC{kAzkAwzB{bCguAvwAgm@wlDce@?be@fmTjqB~mDzw@jeHjbGfxQ_|BoPw|A{aAwy@shBg^ggHofIot`@roAsxDwBcmAsdDsgJnfD_rGsaHg`]oK{vCnK{zArvEfzFjsFjz@b`@g|@o`L_~Ur~Ao{Ab`@{xBn`B~vBz@nvF~{BveJ~mI~lLrl@s~F~vBroAk_AoyL_b@wcAgdBwy@wqDgzK{fFo|Hct@cfGk|DghJ{}BkcNknAcdCjnAkeCcL{bMcwAk}FczB_dDr~AkyC_NwcA{}G_gTsrBc}Ckz@wdHchAwxCwB{dLgyDkuJ{kAohRgaAo}EgdBoiEkzOg}QkgBwjErl@k{BzzA_oAfaFgw@zuAfaAb`EvrKz}Bzm@vkBr}IjbBb|Ab`OzjXziGriXzzPn~`@vwAvt@vdCw`@rpCorHzfAg^bwArg@jsAku@wV_hBkyC_oAorCguK~sAku@c`@cwFbcAkxAncCjxA_tAoxEvbDfnB~{Bn{FrpCzjD~a@we@?ccKgjDccKrSwfBfr@sl@rpCnvAn}@flH',
        'cuqmGzxdoM~R{pAraCz@zw@wo@wGox@ccFojLo`B_|B{oDwuBf^vsCn`BziBo`Bja@j_Ff|Ewe@bj@sl@cj@?bhAjsAjoC?v_Cbo@?',
        '_tfmGr_zoMvhAwy@c[gvC{wEo}Jwy@fh@b`@fqCc`@nbAv_CnmHfdB~a@',
        'crwlG~bwrMgJrpCnlFveYzfAraCntBwBjz@gaFgJ_uMc}H{fKspCcV',
        'gjdmGnv_qMc`@sdNk_A_eFgmEsmGzw@vjOzuFnmM',
        'sj|lGvuoqMjp@gtDsDo|\\{T{~DocC_~FvVz{a@zuAvsM',
        '_|nlG~`aqMgm@bzBgjDwoEggCvvI_SvtE~p@ruCbwFbwFbfBvQrI{mEfjDn~Bwe@kpEni@omCctEciM',
        'ccykG~hdpMj\\bqDbuBnnEfaAfc@niEcQgmEorH_qEg_B',
      ],
    ],
  ],
  [
    'Lake Saint Clair',
    [
      [
        '{nfaG~zazNweEwrFc}CwlS{fF_kHslJ{}BoxErtAgxBcLkbGgnBggC_xIgOkoCsmBwhA_eAzvCsaCvfB{}BbBksA_kHccFk_Kz}BgtIz@swBr~FroAnwCcuBbfBngAz}B_nDbcArnDni@vo@j_AwBn}EgdG~a@o}@{OoyLfm@g|EzlCw_CgsB_}DkH_yAzc@g^jhDni@~p@fr@~iFo~BnoGvBjbGvlDfuAjxF?j{QryAb}H?vu[cuB~jMksAjtRnZnwCfxBz|E{w@bnCruCj`Hk\\~\\',
      ],
    ],
  ],
  ['Oneida Lake', [['_mzfGbgjmMzw@wzBr~AbBraCrgEn}@brUgOzeIknF~pYciHjcI?kg[noBgfPr~AwoY']]],
  [
    'Keuka Lake',
    [
      [
        '{{ccGrbouM_jFgbCr~Fz@rdSzfFbwAr{@bfBv`EvkGzoDvqDbpG_zCseAs~FwwFsxDobA_hGfh@s{EcmA{{Czc@rmBcuBveJkf@o}@wuBsjAcj@olKscB',
      ],
    ],
  ],
  [
    'Seneca Lake',
    [
      [
        '__abG~jetM~jHwrAfm@zm@gdLvkGclIjdAsvTjWotGklBocHbuGoiEjsAcoO~RspCvj@kmD_g@ve@kiA~jW{aFvhPgyIvvDsN~jMrxDnzDrSz`DoZn{FcbDfiB~k@',
      ],
    ],
  ],
  [
    'Cayuga Lake',
    [
      [
        'ocobGfv_rMnfDct@n}@ns@sXjsAwqDzpAgxG~gGwyEnyL{lH~uEkeHjqBwtEr~F{wEvxCc`Eb`@wvDk_A{cE{lC{uKjRk|DsjA~Mkf@jpJ{w@rpWcBz}Bkz@f~Dc`ErgJ_aCj_Fw_CjhDo_En{F_cLfoDk~C',
      ],
    ],
  ],
  [
    'Lake Nipissing',
    [
      [
        '{hkyGflajN{}BzpAgaA_v@sDgdBbzB{iBkeC_uH{h@_eKr{@o}@f~DbaB~xAgEfm@w_Hw|AwhFoi@wsM~dAo{K_eA{w@wy@ju@_eAnsJoi@_qE{lCf}B_mBjhDvBgwEsjAgnLzfAwbDo`GsiDvG_jArgEg|@nFccPntBopD_pCcgS_bEk}FrDggH~f@gtIjhDwiHn`B{eNfdBcdCfaKowHjz@sjArcBgvH~sAwy@zfAnhC{zAjcIcLniEzzA~hIjvBzxBz~DcrAjvBzgCooBzxGc`JjkOoqAvfGsSfjIf^vlIzfAjlGf~DniJni@r}Dz`Dn`GsaCz|Eco@?_jAglMs{E__Igm@~HkhDnwWzcEj}n@ccAbzG__IjkE{@fkA~jCbrF~RjyC_v@zgC',
      ],
    ],
  ],
  ['Canandaigua Lake', [['ovxdGvcsvMv_CocCjeHrtA~pOjgL~mIvnCsmBzfAcwFs{@o{PolK{cJ_fC']]],
  ['Owasco Lake', [['kokdGzy{qMvzGg~DbkBzOowM~wIgsLjoCsoAo}@ntQo{F']]],
  ['Skaneateles Lake', [['_ukdG~wspMrmGciCczGfeIsuCfiGooG~hIwkBnbAknFbQce@kp@fuK{bHr~KwoO']]],
  [
    'Lake Simcoe',
    [
      [
        'knpmGbo`dNvgDrnDni@g@zoD{h@vmA{{CzuAgEbwA~u@~a@~wDkbBrwB{d`@oAon@rb@wVrmBbe@bvDzlCzmJgr@faFcrA_oAoFgsLotB_uHs{O_~PouDw_HsaCzfAc`ErDk_AoeBoZwbDkwDvmF{}Bg@_mG_pCwnHkqGnn@od@jhDns@v_CvpBvfQwcAr{@o`Bgm@syAfdB~f@~dA{pAsg@w_CrjA_oAjp@krIblNcrKbwAs]vnCrSvtOzkFf^jhD{uA~hDrS~dA~xAjR~Rr{@nx@rr[bcA~jH',
      ],
    ],
  ],
  [
    'Big Rideau Lake',
    [
      [
        'gg`qGfljoMo}@w|AbfBrl@fmEzsGjyCni@nn@b`Eb{DntGraCrjAznBo`BoKkbBn}@kMvbDvpBvj@~zJz}BzfKnoBfJjk@gfAkWkfEvbDvcAjtCf}B~lBz`Dni@vqDsaCvbDkeCwuBc}CsjF_nDv_Cn}@bpGo}@~{GgfAw_CkbBk{QwzBcqIgiBorCcxCsrBguAvwAkqLcfQslEgqCfOk`H',
      ],
    ],
  ],
  [
    'Lake Superior',
    [
      [
        'cfuzGfuubOnsEcVvfBjsFrg@v|FcwAjpE{}Box@sdDzvCsmBbmFrg@~kEziBr_DbhArvEjz@ntLocCniJwe@bhFggC~aEjnAn~GwQjzEct@bmAclDfdBspCwlDgiBc~@_qEbrAw|UgnBo{Aka@ozDocHckBos@fuAjzOgm@fmOnZz`NraCjbQzuKrsb@~a@~`HkyCzcaAnZ~aEoi@bj@vhAzjDvsCjd_@{TblDwhAjhDrmLzwYn}EreUjtC~xF~u@vbIjhDfxGr{Jb~JjeCb`Erg@jpEczBcj@oUzvH{zFfhJ~a@n~BjyCj|Dzr@~{BfOz`IspC~}Ag^rlE_bEr}DsaCr{@oqAbmF~xArqEwBnqFfjDf~Dg^n~Lv|AvkG_yAnyVs{@j~Cw_CbwAweJfw@ocCzfKwy@n}@syA_IwsCjnFwkBneB{iBzh@{hJfnLooGfdBgxBr~A~u@v`E{cEfdB~R~qGctE~mD_Nj|DcfBbkB_|B~wSo}@fm^nU~wIjbBzoNvmAneBv_Cby@fgCbiC~gBnfDb`@vsCkhNkfJ_|Bw{Is|BwvDckBw~@kHvvD~mDv~Jj|DbpGr{@fcEvnCvvDzzAz|JvhAcwAfoIftIjhDrqEsg@bwAcnC_lEwzGnfDcqD_tAcuBrg@ksKodEkeCkRgxBfc@cuBryAofDvyEve@j{Bwe@rl@kgGguA_kCbQ_tAbnCgaAvbNs~AnhCkgBjMgbH_eAglCf|@sDnmCr{@n|CzlRry_@jsAzwE~gG~wDzoInfIbzBjbQ{h@jqLrrL~vQziGnzNrxD~nP~pEvmlAzzAv|Fn`Vnub@ziBbfGryFbsa@~oCvgIbt@fbMrgEjjMg~DrgYwhFz_Qg{HjoM{w@b_Cz}BofDnn@r~Fve@??{wE~vBzsBfuAvbDvyEnjVnZbvDs{@z`DguFcqDwqIoqK{fAc`@sxDneBgpF{r@wpBogAwkBo}EczGg{CguAcfB{uAzm@gr@koC_kCjoCkvB~Wsg@j_AfJb{Dw_Cv~@{c@rmBkHz}BfgCnjBf^f}B_Sf|JjdAryAv_CftIfsBrv@bt@r|GzlCjbBfm@roAsv@nyBcwA?~xAj{Bve@jjC{c@~sAggCgm@f^vqDb`EzvHjzEbgNrgEzlH_q@jsAfgCvxMfr@foNjkJ~qj@r~Arh`@onEzsQsvEbzGcwAz|@{cEcuBk|DsfHo`GgzPgaFkpJox@gkF{tDw~J{iGkhIk_AsqEk|DsbJsdDocCcrAw~E{qCgdBc}CoyL_ogAgk`B_wB_jKkhSsx]srQgoq@_}D{wYoZowHkeCcjJ{nG_pf@{iVcyaAk_FwxHox@okDotBgiBsXkiAfr@k`Hgr@sjA{uA?kgBcjJ_kCc_CvBkxFo}@~MgsB{iGsg@bVgOfhEgpAwiCw_CcxRguAjsAk|DsyF_wBccAgxBb~@oi@ce@b~@wxCsjAgm@_zHbGsiDofDc{DgfAce@obArIcmAo`BsXcnCbmA{uAfqCkjCwBkqG_fC{lCwgDoeB{uFoxOc}_AsrBkdFf^_hBneB_]rpCr~AveJvrKrjKf}BnqAsg@ve@~u@v|AvLzr@~sA_NrrBve@rjAztIbtErg@ccA_|B{dB?kbGo`B{sLgmEwdMkbLo~BkbGkjC_yAj_AgpA{hJgoS_wBox@_yAkMgxG{r@wwAotBoPwyE~sAox@w~@kdAwmFc~@flCcwAn}@o`GbLooBcfBgiBweEc{Dcj@kp@c_CrDsdDroAsdNv|AgdBfvM_}DfmJjeCziVjk^z}BzsGzzAjxAfgHrlE?ofDziBve@z`D_jAnoBsDcrAscGwy@vy@kyCkjCb`@s~Ac`@gc@kk@oAcrAzzAkgB{YooBgyDs~FoxEjvBsg@ni@oqA_NwkBwy@_mBsrBwrAwQo}EoqAk{Bo`BzgCkhDzw@kvBc[rl@wuB~dFczBrX_rBctE{xGbiHriDcLgyDkbBskCsrGk_F{oIghJ{wEjz@__Ik_As_IbqSoeB~hDw}CfgCs{EggCspHblDw|AjMgaAcaBbfBo_@r{@_eAbL{zAkk@_cBni@_~AoFgdBslEstKfuAc`Eoi@olAwbDkvBoKwrA~xA{c@v_Czc@~R{qCbfG{xL~Mc`Jv|Ao}EwV_bJb`@{fA~lBfr@?cmPvwAwoEzeDcj@b`@_aCwpBskH?o`Bj\\wwAfaAod@vpBzw@nlAw_ColAopNb`@{jDzaF{}L?kjHjpEowCni@__IgpA_xI?kuOsoAonJroAwgDk\\_rBglCb`@we@ovArD_eAbwFobKzzA{|Jo}Eo}T{}BsuCjsAcsCfpAwxMfdGrtAve@kjMox@wuBccAkR_yAgoNnFgoDz}Bn_@?{yDn}@srBrjAvVzTzaAr~Awj@fdB_kCjeCgw@v|AcdCfJs}DjmDb_CbxCcpGznBoyB~vBfJr~Ac~@bfGon@raHszCjkE~HzwEomHfuAbmAbwAcmAnoBjk@rmGsvEb`JskCr{EozDnfIskCjwIsmLntBkf@vsC_bJbuBw[v_CkbGn`G{uFjkEstUvbDo_h@oFsgTc`Eck[_tAgicAj`CokD{fAoqArIsxDfaAovAr~Agc@noBj\\rxIb{NfaAbcAbfBfTvnCsmBfaAw{DzzFvaGjvBn}@zOzjDzfAbwAbfBv~@jdA_uCzfAnFncCz`DraHrhBsInvAjbBku@n`BoyBrfCowHrsDco@jmDkiFb{DweTvhFkqLr~AwfBbhFstAvzB_yAvj@gtI~vGgvCn`B_|BbnCzc@nlA~aEzuKvbIj_AzvCb`EzTj_AjoCrl@bVzfFcpBzoDrkCzkAftDj}Ar{@btEwLfpAvzBvpBgaArpC{bHjM_qJrmGoqFr{@{lCsDg_BwsC_DknAo~Bvy@wrKce@wnHnKkoC~jHo|MrmB_Xn}EzmEsDniEksAn`GvgD~zOn`Gsg@nrCr]fgCjqBvsC_]fxBk}A?kyCokIwgD{r@klBjqBs{ErxDcfBvkBfw@~uEf~IniJjeMjnFj~CraCjCn`B{iGf~D{{Cr~AokD',
        'svszGrzqoOchAgh@sjAnZcLbhFgr@?{`DocC{}Bj_AcrAfiBc`@bsC~\\zsBnqA~dAraC~HbtEo~BjtCkWzT_cBoqAsq@fuAsoAcLkzE',
        '{e{gHfsvqOolA_{@{iB~k@sl@jmDroAfkAnUzfFnn@r~AzfAcBzc@ghJroAni@_mBgpF',
        'c_kbHzyoiOknAswBchAfOg|@rcB{wEjeWnZjjWrjF~bLve@~mDb`@nFroAcLryA_~Avj@_bErS_pMo`BgcJjdA{sBvQkoCs{@sjKsjAsuCrDs{E',
        'sbl`HnxjvO{h@?g_GviHgxBzcJ{@~ml@bcAboO~{BncMjtCryFco@frEz}BvtEbuGreUjnPfsQrrGblNr~FfkAvzGvGvmAsoArXwrPfjDsqEoi@kvGs{@_tAotBwB_eAjnAnlAbbDsvE_nD_|B{wEziLvwAnoBr{@btEvqIfaAzc@zfA_SbcKs}IsmB_iDksP_{JcrAolFofDstAwj@wmAgJgfFczB~dAcuB_Xk|DkhD_SksFo`GclI{iBczGorCkgBscBwsHc~EkdKsoAneBs~ArtKsjAknAsDcmKguAktMfuAgrOkvBo_JkHskC',
        '{wddH~u~{OkwD_wGc`Efm@saCkoCk|DkeM{iBkhDocCgbCn}@jdA~dAznGo`B{kAwhAcdCf_GbuQg^vfBr{@fhEk\\bmAjbGvxMwwA?vzGblNneBj{GcBrdDruCbpG~RzxGjqLfga@fgH~}PzfAs`A{fA{`Ini@?v_CzlHvsCrtAvt@oFnKcmAziBswB~a@_fC{OgqCozIkl`@{c@cgIoi@??~iP{wEgtIspMs}q@ohCs_I',
        '{zg~GnczfPcwAcj@?jaEnoBfbC~rDvhAjkEvV_tAojG{nBskC{rEb[',
        'o~uiHzbsxOnlAb[~xAsyFfsBofDcaG{E{zAjdA{h@jyCbkBblD',
        '{feiHbvexOjnFf~NbwK{pAv|FshBfm@ocCo}@clDkeCsIczB{|E{fAw_Mfr@g_Qwy@wt@__D~Cjk@s_Dsv@kiA{}GgT_yAoi@_eAruf@~dAf{H',
        'wvohHrtfvO{uAsePctEjeHciHnxE{TfzF~a@jqBffAf|@raCsb@fgCkhDzfAja@ziBnhCbcA_bJ',
        'k}reHnk|~O~aErlJrl@kWryAwfBoi@{fAroAoeBs~Fs_S_g@rkCwwA~vBwBfwEvQrcB',
        'cishHv|ytO{qCckBgpAbxMvbDkxA~sA_fCsSskC',
        '_d}|Gbm{gPs`AwGgdBjbBjjC~cNraCbsCveErzMraC~{B~gBsD~a@{zA{lCcuGk_AkwIcfB{uAsIbpBsjAc~@guA{vCsyAs~K',
        'kgj}Grp|bO~pEn~Bw_CggW{Tz`IgdBv~Ezh@bfB',
        'wuo}Gvu_iPriDs~F_yA_xDsdDjbB_yAbtE~mDb_C',
        'o|p}GbypgPw|Ag@cLvaBrmB~iPjjCvqDzc@sq@sIcdMfuAsbEw|Av[gaA_]s~AsaC',
        'kju}GbzbjPsdDkjCksAryAb}CryFvy@~Cj_AgdBg^shB',
      ],
    ],
  ],
  [
    'Lake Michigan',
    [
      [
        'khpvGroldOvvDnpDb`@~{BoZjaY{w@nlFzh@?n{F_dIfc@jnAziGrtFvbIjdPz~DbdCjdFbj@~dFkf@niE_~AjtC{xBveE{lHneBcoTnfDvxCfpAvxHwBzd[rg@fsGn}J~f^biCvoE~rDvsCrjFbo@nrWcdC~xPzzAvqNzcEz}LntGryPnrMgJrkC_hB~H{nB_yA_yF{m@smBcsC_tF_aCweJwt@glCsjAolAnZkp@bcAbQvbDrjKnjBvbDf~Dfm@siDvdC~|DfjIjxAryAfuAb}Cnx@kqBz`D{qHzqCkkT_bJgvCvo@nZbyEs~F_kC_eFwpGclIjyCwvDcBksAghEcfG{oD_tAsN_S~jC~{BfjDbLbwFbt@rjA~{L~~HrdIziLvkBb`@vwPvrKj\\vaBoZrhB_wBv{DgaArhGbLj_ArmBni@bnH~eHwj@riDzc@rkHjsAzYzcE_XjnPzpA~gB_g@bhArv@vy@bwFon@nsEnlAjoCbt@ffFvkBbqDf{Cb|ArxDccAfvC{iBnwCwo@jyCz@fpP~wD~{Gr]niEsyAvkGvrAbiRfsLvbNvpGbcFzcEnrHrzMvvD~wDnlFnUj_PooLvnC~u@faUkyCzfFz^frEv}CrdIztIniErmB~sF~RveJwvDf~Dwt@v}u@w_\\zzAcuBccAwmAgdBcpLjhDbdCv_CjyHziV_sIfpKczBr{Ew}CzuAni@~~CsjAbxp@kRjkm@zoIjtMbvD~sZb}MrpWreUb~c@~pTroKjmInaIbrKz`DbtJvdCb_C~vQnrk@v_Hrr`@jk@vrPsjAziQguAbhFgpAvj@ocCgTjz@rgE{xBbyEguPjkO{cEziBciMvsC__IzyDogProA_jFjxAsyAjiAchAz|E{oDvqDsgEffAcnHzrEsvEjbBksFr{@cxMbVk|DovAw_Rku@oxObj@{cEsq@wkB~p@sdDjH_vJgcEsvO{w@ohCvhAkwIr_I{zPni@spCrq@ciCzdB_b@fjDoqAzm@clIc}C{}BgTclD~mDcqI{zA_nIfbCo}EnFkwS{|EkbQknKwwFsyA_gEb~@ktCg^ktRcdMocHk~C{h@zm@gaAsb@gaArb@k_Aku@_wBkMc`JjzEs{T_eAggC_mBkwI{pA_ePwgIwbDc{DggCceJksAkvB{fFs}DkeC_]kbBbe@gdGf_Gw_Hz^g~IcqDsm[osEkqG{xB_eF__DsrG_kHkbGwgDspCg^_yKkaEciCcGs~AfnGspH~jHsrBz~DnhC~lGobAnmC~iFbqIckB_b@oFz{CzfAjmDzcEfiGv|F~_FvnHzhEr~Agw@~lGzaFvt@ffAjjCj{LjtCbuG~gBjeCv|FbpBfaAnhCwQb}HkjCvhFgpAzaA{c@c~@wbIgpA_eF_bEocCve@slEknAoxEwpGc`Jc}C{}GkwIkhD_mB_sDjdAofDgtD{uAs|G_yAsoPkbBwrFguAkiA{oI_XocH_vEotGju@ocCsSwkB_mGcgl@{ai@kvG{iBwsCkmD_kHsmB{oI{}GwkBorCslJksF_bE_nNwtE{iBotGwe@{uFo{A{}B_tAczBcxC__I{sB{uA{fA?ojBbxCc`@zhJ~dFnoBg@vhFo~BjsKjf@jbB{Yj}AotB{iBolAsjAgpK{kAsbE{{C{pA_sDgeD{zA?_kCouDwhA_b@ocCvy@o}@_oAcQk}Fz`Dg|Jwt@{gCceEgxGg|@c|Fn}@_kCvwA{fAzzKjkEjeC_b@wVvwKrlEfaAjk@vzBrsDr`Ab`EfuFjdAfTrsD_kC~dFshLk\\s`AgaA{@sxDbrA_tAgJkMotB_`FoyBguAk}Agr@weEkzE_oA_Ss`FksAs~FocC{bC_tAojLwe@gm@wj@fm@c`JsdDsmGcoE_nDw_HkvB_r`@rrB_zRv}C_qJspCfYw|Agm@co@_rB_eAs}SbL{`Xoi@ckBkeH{rEgrJguKsv@o~Bb`@wqNksA{zFbzB{wEguAw`E~a@cdC~oCccF~dAkuTvnCkhIncCs|Q~mIkoMbqD_fCzzAsnIzfAoyBnoB{r@rrBkvBnoBooG~dKkf@',
        'kx_sGnd~qOw_C{pA{nBn}@gyDku@{@ngKcwAb}CzuAbcAbnCzc@f^nrCbfLzjDzw@rqEvzBzzAgm@nhHvy@jsAjzEznBrlEv[z{CfsB~{B??n~BjhIzmJn}EbxC~gGzpAbwFkk@rjFc}CjyCccF{@s~FsgJstK{fF{iBocCs~FwpBzqC{cEsoAkhIwzGocC{w@soAwpBrl@_uC_kCwLsoA_q@c`@gbC{r@oi@s~FzlHcQ{eDr{@kmD_qErtAkbGstAgiBfuAoF_uCvpBwmF',
        'gdpuGvywhOkkJzpA{hEo_@_wBj_Asl@gEknAojBksAbfLbfGbj@jgGfhEvkGreAfaF~vBnoBsaC~a@_bEkk@_eFkbB_gEsaCoeB',
        'oupvGn~ohO_eAwB{@z}BgjDjeHj`C~Wr~AolAzkAshGwy@kbB',
        '{|atGjj{jOwkBce@cfB~p@ozD~qGb`@~a@fmJ{`I',
        '_ktqGb`tlO_wGcdHsoAbtEnZ~qBnqAjxAbfBfh@vwAc[vy@ohC',
        '_u_tGntbqOcfB{EsjAngAve@j|IocCfqCrpCzzAn`G{JntBrmBj\\s{@k\\_jFjk@seK{uAfm@slE{nB',
        'sberGjzvkOs{@zuAwhF{uA_jAfm@{lCb|Fjp@feD~vBjxArdI_qEjbBw}CcrAgyD',
      ],
    ],
  ],
  [
    'Lake Huron',
    [
      [
        '{wdpGfbfeNrS~~MolAf`Dzw@zjDksAb~@?blNgaF_l@c`@jdAgJf~Io}EcbD{iB~qBzc@r}Nj\\fkAnzDbpBbo@j}Aco@feDnZn~Br|Bvj@~gGgm@f{C{rJveEkmIj_AsNbwKroAfjN?rmBvo@zzFjrIn`BvaGsuHjuYsg@jmNsaCbaG_tAzrOs~Fv~Jg^nvK_jAv_CsmQf_G{fAvaGfaAfcO~rDjiKn~QrvTg|Eb`@w_WgoI_tFns@_|B~iFoZrzHzw@zgHbiCfxGjwDz_GzEfr@o}@fYc}Cc`@_qEspMsoFoyGwkBgr@srGzm@oxEkqGksA_v@oi@fhE~dA~`Hr~AvmAfgCseAfJziBfiBraCfJjgBcfBkCr{@bcKwj@?c{DgaF{kA~WknA~kOwVnUsxDstAkk@fxBfdBvdHczBnx@kzO?s~FjmIorC~p@_|Bkp@okD{rEwkBgh@w|AzlCz@nrz@_b@fgCguA{@kk@~dAfuAr}D{@~jCj\\v`@jbBgm@~a@fqC~xAv[n{Aku@zh@kbBkp@_oFr~AkiAnqAshGcwA{eDr~Fv_CvQglCj|DokDnn@{gCfjDwkBnlAcuBziBgc@rl@otBvkL{|E_|BccAbcAcmAgpAomCbLs`AbcAon@jsAzpA?gjDzcJz_BzcEwLrmBceErjFos@v_CcfGruCfh@ziLkiAvkBf`D~xFsxD~sF?bkBf|@n{PjjRjeMf~DbwAfdLr{@zsBnfIbpGz`DnmHfpAbe@zcEce@jbBrSb`JbxCfuK~vGn`GzaKziBfdBjbB~WboOksAveJsmBzjq@zaAr~_@omC~_PrjAz}GjvBrgEbiC~gQrzWztDnyLrXjzEbcAbzBbfQvrPfpAj{B~gBvcFjbLn~j@f^bwF_qOnnJsaa@rzHk`a@j`CwbNniE{jv@veJkkJb~E__IjgBsvJzjIkvGnoLkqGvyT{@rwGjqBzuKnlFfjIve@z}GbkBj_FvVf~NfyIfzKr{@rjP~p@odJzkAwhAncHvlIr~Fv|ArpHzlHnoGrfCznBrcB_Sj{B{`DvaB~a@jiAruMz_LblDjzEn`B~sF_b@b|F_|B~bGccAb}HsjAn~BcwAvsHc`EbpGwbDnoB{oDve@s{EckB{lHwB_|B{gC_v@_IsjAnjBsdNc~E{cE_dD_yAwaGjk@_fH{uAolFni@s~Fs~FwkB_q@srBsIktHco@{nBgmEcL{w@{nBwhAoPwhUo`Bs{EsfCgxBoqF?{_GriDrtAksKgnLoi@kqGowCo~B{oI{fA_ei@gh@_nNgjDkkTfdBgvMfhEoiJjbQkbGfpAgaArrB{w@kCoi@obA__I{uAccAwzBwVsvEjpEcuGfm@smLwkBvy@guArjFspCrq@on@o~BkzJn~Bs{@v~Es~Kj~HocCbB_|B{`DwtJr}NczBrwGct@~vG?nmHczB~{LwbD~~Ckz@~vBoK~_K{iBvhK_hG~mI{iBj{G_Sf{\\gm@j{Bw|Ar~AwbIfsBkbB~nAkjHn}J{cEjlQ~RfkZgaAv|ForHf`NglH~mXocCzhEk\\fdBj\\nyB_eKjf@b`@k`HooBsnDgm@~lBkvBbo@ocCsSguAs~AgdB~gBwhAoFksAwy@gpAc`EkhI{aAwmA{bCvV_sDfuAgcE_v@_|B~a@_|BzzAs~AfaFobA_yA{aFv_CwlD_sD_oAf^_}IfiBo`GguA{qCfuAgsGsIkxKzwEgzi@sjAk|D_b@{oI~a@w|As~FstA{TbkBorCnlFwy@z`I_nIrgJ{zAkCslEsdDgpAbiH?~mDocC~sAoZ~qBgJ~fJn`B~oCsoFfdG_eAkCc`@wnCocCkfEkH_uCotGr`F_qJr{@zTwdHz}BcvIo`Bw`@~M{rE~xA{sGgOkaY{r@gbCfmE_eAbt@_~Frg@osOfdBgbHwy@c_RzwEkgGsl@kzJnwCw~Tnn@{lMjqB{sLzzAknUgaAsdDfgCkaJve@{fK_tA__Io}@gxj@{qCkcNjsAzm@fsBzpFv|AzzArl@_kCoqAsxXkvBkdKwQsxDfsBve@ccAszH?_nNjsAwe@gJngF~p@rdDncCkfJwe@chFfm@s_IbqDouIkHwiCvt@{}BcfBg`Dv_CswQfm@wmx@be@?rpCbiHjvBzzArdD_l@~sAgkAk_FwnCk}A~k@gfA__NgvCos@w_CglCsIo`Bz}BsiDr{@_uHfxB~a@vhAseAbnHzf_@gxB_|Qct@s_Sj_AjkEve@jeMffA~aEfm@_`FwBwrFbuBntBbfGvwP{^kzEsuHc}R_yAc}HjhDzxB~u@oKsDkuEoqAkgGjdA{wEv_CweY_SwtEcqDcmKwwAziBnUrkCvsCfaFoi@ni@{nBs}Dwt@s`F~p@_pCbwKr|Bzr@{zAczBkyRwBsyFroAcmPsoAgjDz}BosE~RgnBo}@slEksAsjA~xFwt@jk@gaA{iBgfA?spCz`DksAztDka@bcAgw@nx@_wGnbAreAcQvnCv|ArNzw@swBvB_zC~gBsXf{CoiEjtCv~@fdB{Tb}CgqCv|AweEve@fbCnn@?ni@ctEbwAv`@bcAgh@nlAkoH~u@gh@jwDrq@fO{uAjyCod@nFcrAw|AwyEwBctEw|Agm@c}CraCrD{}Bn}@gaAniJcsCnfNfkA~lBod@n`GosEbrAbwAvpBovAnx@k`C{uA_b@_yAwBwbDzpAfOceEnUwy@z`D~dArjFwcAsDswG~gB{`D~u@ggH{@_tA_v@ka@_wBnwCchAbQs|BotBwy@{cJzc@sxDzzA{xBrpCvLn`BskCb}CogAfgHfuFjsAboEzzAfnBfdBrXfaAoyBr|Bvj@bwAsyAcwAkz@wwAszCjeCoyBni@wlDjmDo~B~yCv`@vy@nfDoi@ntLj_A{^fdB{oDni@~sAncCsiDbkBwbIfjDw`@faAogAr{@{`IzoIgc@zfA_rB_tA_`FryAohCb`@suCznBjp@n}@oPvwA{sBrXckBzw@kRfpAjmD~xAg_GjsAgm@z`Dn}@zr@shBwBcgD{zA{}Bw_CgTcuBfqC{}BkjHj_Awt@~aERfsGneGjsAwQraC_uHn}@_v@',
        'k_ypGncehNo}@vfBrg@jyHo}@fgCz}Bzm@fxG_`FjbB{lCnFshB{zAnqAwqIgrE',
        'sqrsGfrsqN{@vkB_tAzqC~dAnlAzOn`BjvBw~EnFwpB{}Bc|A',
        '{qntG~harNsuCwoE{`IcvDn}@zsLjyCnrHfjDvkBrrBw~Eg^olF',
        'khpvG~c~pN{c@rmBzc@ftSwtJcbI_sDcQ_hB~u@{TnvAfc@z_BrsI~kJ~~H~pEfsBjf@bwF_I_b@jbBwsCfeDoxEjxAgmJssD_|BjHgfAj{BwQzcJo}@jiAocHo`BsmBn`BckBfnG~RbiHziBzbHvsCzzFvqDnaD~uJj~CfaAraC{Tn`B_|Bw`@_eFbcFkyCzuAsaCoKbzBbwKcfBr{@_yFfT{O~iAjyCnmWbfGreFguA{Ek_Azh@_SnuDzwEbtEjsAbnH~sAzOnn@wo@ve@sxDv_Czm@sg@{yDzOwwA~dA_eA~{BrIvyEfcEsXjp@_kCfm@o`BfpA{nBb{D_NbcAz}BrnD_Sj_AclDbmA_S~p@jjC~`M{E~{BcuGntBsl@nbF{iBrkCs~AoAgjIcbDct@cGgYrb@bLftD~gBbiCzh@vfLni@bkBjyC~nArSreAoZrnDwwA~u@ce@zuAsSjrDzuFnyG{@bcA_qEvmA_hBjxFvy@vbDvcFj_FbkGoFjnAs~Fzc@o|Rb}Cs`KbQ_sIbo@_hBntBzOj_AkuJ~MsiDknAohCrv@gaAj\\chFbcAk`CzE{r@_jAgxBzzA{oD_eAc~@oFgfAzcEchKjbBcxRzxGopNj_AkdUnhC_yAf^kdAct@kpEbtEofDvwAswG~gB{vCjMwrKfm@saCv_CfTzTohCjqBogAox@cgI_jF{cE{r@wdHciMwuQgxB{}L~Rw~@zw@_l@n`Bfh@rv@bvDfoDbxCj_AfrEjqGjhIvBvy@kk@~MguAsq@~a@v}C~~Cz{HrmBnqAvGwiCccAcwFjwDoeBzzA_uHct@{iGcfLkxKknAsoFct@vo@cxCs~AweJcyJwe@~xAcfGosJkjH_hB',
        'w~msGrkthNf|E{iBzzAcpBnKgkA{Tku@ooBk_Aka@chAjsAbj@kbGo_Okk@ni@gjD{bC_g@zbCkk@oi@{@ziBnuD~eHg_BrwGvnCnlF~xAnd@',
        'knmvGfyzaOw|A~vGgpAfYoqAb|AnfDjiA{lC~oRoF~hDj_AzqCjqLcpQfaAsgEwVghJ{lHscG',
        'kuowGbaf{Nkp@f^rXfyDwhFv}HfpAbrKruHjrInfDvrAz}BfJnUccKb}CcnHkHsoFsrG{~I{uAct@olF{c@',
        '_}nwGrcxaO_wBr~AoKf`DcrA_b@_g@ve@co@~hDfuAv_Cni@?ni@w_Crl@rtAjnAs~FnFscG',
        '{ntxGr|~~NoqA{_BfxBwvIckG{pAwhFczBw|Ab`@fO~cDwe@zfAgjDvkB_SbiHkhDzwEccA~zJryAnlFwkBjkJ?vsCrxDRzrJ_sDnqA_v@z`I_tKnlF{iBbzBkmDz`Ds`A{EomCsmBkyCs{@sq@_wG_l@',
        'stkwGz|v|NcwK{kFwhAfxB{kAbdHsaHbfBwwAjlB_mBzsG{OnlKnZ~mDv|ArDvwA_jFfiB{@nx@ve@~~C~zOjhDnsEspCnvFg^ncCraCzsB~xA~Mvy@kgBchAoZ~R{|@jeC_pCvhAowCroA_g@{h@gbC?chFnqA{hEooBceEz@{gCfsBwaGbt@{jIgOwlDkz@kqB',
        'oblyGjij`OkhDrtAccFjdF?vbDjp@nn@niEjk@bfGccFjsA_aCobAopDkeC_b@',
        'c~jwGvj`xNb}CwtE~u@_sIchA_iIccFcvD_hBnPgaAvbIfxBjfObiCwBni@zpAoi@b_C',
        '_x}wG~sbuNbxCosEj_A{_GwkBvhA{fFfm@gm@v|AvQnqAruCblD',
        'cv}wGzngsN~xAgpAr|B_fHgm@c_CgJogFfJ_eAfxB{lCo`BgnBwpB~Wc`@z|@ocCkxAwhAf|@{c@~lBrD~lBn}@v~@gr@~oCfr@noLrg@raCbwAjH',
      ],
    ],
  ],
  [
    'Whitefish Bay',
    [
      ['ck~}GbekdOrrBbfBka@rSgpAwzB'],
      [
        'cfuzGfuubOnsEcVvfBjsFrg@v|FcwAjpE{}Box@sdDzvCsmBbmFrg@~kEziBr_DbhArvEjz@ntLocCniJwe@bhFggC~aE~xAzaKk\\~vBsaCncCs~Azm@spCwlDgiBc~@_qEbrAgyXspCozDocHckBos@jMfqCogi@knd@jnAsl@fdBwxCjk@ciCjM_qJrmGoqFr{@{lCsDg_BwsC_DknAo~Bvy@wrKce@wnHnKkoC~jHo|MrmB_Xn}EzmEsDniEksAn`GvgD~zOn`Gsg@nrCr]fgCjqBvsC_]fxBk}A?kyCokIwgD{r@klBjqBs{ErxDcfBvkBfw@~uEf~IniJjeMjnFj~CraCjCn`B{iGf~D{{Cr~AokD',
        'kgj}Grp|bO~pEn~Bw_CggW{Tz`IgdBv~Ezh@bfB',
      ],
    ],
  ],
  [
    'Saginaw Bay',
    [
      [
        'wb|kGjouyNfsGfiLve@z}GbkBj_FvVf~NfyIfzKr{@rjP~p@odJzkAwhAncHvlIr~Fv|ArpHzlHnoGrfCznBrcB_Sj{B{`DvaB~a@jiAruMz_LblDjzEn`B~sF_b@b|F_|B~bGccAb}HsjAn~BcwAvsH_eAzlC{}GvrF{oDve@s{EckB{lHwB_|B{gC_v@_IsjAnjBsdNc~E{cE_dD_yAwaGjk@_fH{uAolFni@s~Fs~FwkB_q@srBsIktHco@{nBgmEcL{w@{nBwhAoPwhUo`Bs{EsfCgxBoqF?{_GriDrtAksKgnLoi@kqGkbBo`BggCcy@zj{@cq{@',
      ],
    ],
  ],
  [
    'North Channel',
    [
      [
        'o|wwGvk}rNfvHojBsmBn`BckBfnG~RbiHziBzbHn}EzjIj_FvsCr~Fb|AfaAraC{Tn`B_|Bw`@_eFbcFkyCzuAsaCoKbzBbwKcfBr{@_yFfT{O~iAjyCnmWbfGreFguA{Ek_Azh@_SnuDzwEbtEjsAbnH~sAzOnn@wo@ve@sxDv_Czm@sg@{yDzOwwA~dA_eA~{BrIvyEfcEsXjp@_kCfm@o`BfpA{nBb{D_NbcAz}BrnD_Sj_AclDbmA_S~p@jjC~`M{E~{BcuGntBsl@nbF{iBrkCs~AoAgjIcbDct@cGgYrb@bLftD~gBbiCzh@vfLni@bkBjyC~nArSreAoZrnDwwA~u@ce@zuAsSjrDzuFnyG{@bcA_qEvmA_hBjxFvy@vbD~a@~~Mkp@f^rXfyDwhFv}HfpAbrKjnFnjGo~BvhF_vEwpBwhAfxB{kAbdHsaHbfBwwAjlB_mBzsGrIn{Pv|ArDvwA_jFjp@S{lMvtYckG{pAwhFczBw|Ab`@fO~cDgpK~qBrg@osOfdBgbHwy@c_RzwEkgGsl@kzJnwCw~Tnn@{lMjqB{sLzzAknUgaAsdDfgCkaJve@{fK_tA__Io}@gxj@{qCkcNjsAzm@fsBzpFv|AzzArl@_kCoqAsxXkvBkdKwQsxDfsBve@ccAszH?_nNjsAwe@gJngF~p@rdDncCkfJwe@chFfm@s_IbqDouIkHwiCvt@{}BcfBg`Dv_CswQjHseKnnJc_Czr@veEbwAjH~xAgpAr~A{pF',
        'c~jwGvj`xNb}CwtE~u@_sIchA_iIccFcvD_hBnPgaAvbIfxBjfObiCwBni@zpAoi@b_C',
        '_x}wG~sbuNbxCosEj_A{_GwkBvhA{fFfm@gm@v|AvQnqAruCblD',
      ],
    ],
  ],
  [
    'Georgian Bay',
    [
      [
        '{wdpGfbfeNrS~~MolAf`Dzw@zjDksAb~@?blNgaF_l@c`@jdAgJf~Io}EcbD{iB~qBzc@r}Nj\\fkAnzDbpBbo@j}Aco@feDnZn~Br|Bvj@~gGgm@f{C{rJveEkmIj_AsNbwKroAfjN?rmBvo@zzFjrIn`BvaGsuHjuYsg@jmNsaCbaG_tAzrOs~Fv~Jg^nvK_jAv_CsmQf_G{fAvaGfaAfcO~rDjiKn~QrvTg|Eb`@w_WgoI_tFns@_|B~iFoZrzHzw@zgHbiCfxGjwDz_GzEfr@o}@fYc}Cc`@_qEspMsoFoyGwkBgr@srGzm@oxEkqGksA_v@oi@fhE~dA~`Hr~AvmAfgCseAfJziBfiBraCfJjgBcfBkCr{@bcKwj@?c{DgaF{kA~WknA~kOwVnUsxDstAkk@fxBfdBvdHczBnx@kzO?s~FjmIorC~p@_|Bkp@okD{rEwkBgh@w|AzlCz@nrz@segA~bVcxCs~AweJcyJwe@~xAcfGosJkjH_hB{c@rmBzc@ftSwtJcbI_sDcQ_hB~u@{TnvAcdHwhFsuHc}R_yAc}HjhDzxB~u@oKsDkuEoqAkgGjdA{wEv_CweY_SwtEcqDcmKwwAziBnUrkCvsCfaFoi@ni@{nBs}Dwt@s`F~p@_pCbwKr|Bzr@{zAczBkyRwBsyFroAcmPsoAgjDz}BosE~RgnBo}@slEksAsjA~xFwt@jk@gaA{iBgfA?spCz`DksAztDka@bcAgw@nx@_wGnbAreAcQvnCv|ArNzw@swBvB_zC~gBsXf{CoiEjtCv~@fdB{Tb}CgqCv|AweEve@fbCnn@?ni@ctEbwAv`@bcAgh@nlAkoH~u@gh@jwDrq@fO{uAjyCod@nFcrAw|AwyEwBctEw|Agm@c}CraCrD{}Bn}@gaAniJcsCnfNfkA~lBod@n`GosEbrAbwAvpBovAnx@k`C{uA_b@_yAwBwbDzpAfOceEnUwy@z`D~dArjFwcAsDswG~gB{`D~u@ggH{@_tA_v@ka@_wBnwCchAbQs|BotBwy@{cJzc@sxDzzA{xBrpCvLn`BskCb}CogAfgHfuFjsAboEzzAfnBfdBrXfaAoyBr|Bvj@bwAsyAcwAkz@wwAszCjeCoyBni@wlDjmDo~B~yCv`@vy@nfDoi@ntLj_A{^fdB{oDni@~sAncCsiDbkBwbIfjDw`@faAogAr{@{`IzoIgc@zfA_rB_tA_`FryAohCb`@suCznBjp@n}@oPvwA{sBrXckBzw@kRfpAjmD~xAg_GjsAgm@z`Dn}@zr@shBwBcgD{zA{}Bw_CgTcuBfqC{}BkjHj_Awt@~aERfsGneGjsAwQraC_uHn}@_v@',
        'ws{pGzmvhNz}Bzm@nhCkxAbrFotGnFshB{zAnqAwqIgrEo}@vfBrg@jyHo}@fgC',
        'wxpsGbfshN~xAnd@z{Cg|@jvB{_Bjp@ciC{Tku@ooBk_Aka@chAjsAbj@kbGo_Okk@ni@gjD{bC_g@zbCkk@oi@{@ziBnuD~eHg_BrwGvnCnlF',
      ],
    ],
  ],
  [
    'St. Marys River',
    [
      [
        'kb|yGj|w`O{TvdH{sBv`@wtOvxHsfH~|Igw@bdHrSjjCvy@rmBvrFreF~lBv{DosEbVgYwbDwwAnd@guAwuBwhA_cGct@kuJrtAc}Hon@cuGk}AwmFobAwwFfaAgpKjoHojGn~BrjAfoIfzAz|@znBroFgTbbDg~D_NzrE_zMbyJc`EfEccAo_@cyJowHkdAniJgaArmBbjEf{HfhEnkDjdAwlDnbAwy@fpKc_Cv`EsaHjsAzY',
      ],
    ],
  ],
  [
    'Lake Nipigon',
    [
      [
        'kmnpHfmz}OfJkbGwkB_cGckBo{A_nIgnBozIos@wwA{uA{kA{uF{oIskMknAweEfYcwFv_C_jFzzFomCc`EssI{OwiCfvCswBjp@cmFbcAoqAraHg{C?_nDjhDogFj\\cuGsl@{aA_eFnx@o`BfgC?b_CwkBwB_v@ngAggCn}@~dAn_Eo{FzaKchAf|@whAstA_q@kaEboEgtNvyEomCrjAwlNblN{oI~~Ck_A~{BbQr{@b|A{kFj_F{c@fpFnfI{yDfxBsXfgCbQjyHbsCg^khD_vE{vCw|Ak_FbhAggCniE{jD?ogFziBwuGzqCka@j_AfpAc`@fxBkjCnvAzwEjrDfm@cGnqAn~Bsl@zlCf@vbDzuArfHfaAkxAbQosObcAoUfpKbj@vy@zr@f^rdDruCfkAvhAwQjnA{aFfxB{c@vnHf^btEoi@v_Hn_Ev_CjiFnlK{pAbxCrjAvbD_hBznGkbBrsD~f@k_AryAciHbfBknAz}Bve@bcAj|DbzBwsCnbFwkBn}@b`@f}Lj_FzzA~vG~zEvgDnpD_DfaAweJniEwtEcmAkp@b~@b`@vrA~oCrzCwjEju@w}Hkk@otBjfE{}BkMcrA~nAzOzdBjhD~p@jgBcLvwAc}C~aEoFjM{pAryAvy@riDrdIfvCfcEvVngA_nDjoM?bhFw_CzfF{wErfCc`@giBciCwlDgaKwqDsg@sjA?soF_hBk_A{Tw~@z}BovKwe@stA_bEkCguAnn@_v@~gB~a@ffKf~D~kJ{fF~tCrg@fuAbcKsl@bQjlBf~DbfB?riDb`EnxOncCr~FjbBbcAkpJzoD_eAn`GkqB~lB__Drg@{w@ogArDshBfxG{xGr~AkuJ{c@ct@ccFscBozDn_@_bEjoC{`DgkAwe@btEon@sl@w_Cfr@w}HwxCk_AjuE~mDn}@~dF~lG{r@vfBcqDfw@zc@bt@foDrjAkgBju@sdIb[fxBzhEgxBzw@wwKklBkhDgsBn}@srBrsI~RvbDkxKg^ksAgjD_tAcQs_DsyAwLw_Cf^chAzpAwhAzfFguAw[knAcdC~a@w|AknAgdB_SorHciCcaBwy@{iBwkB~lBoZj{BksAb`@ox@wkBgaAbVozDzpKkeC~\\_b@_g@',
        'obkpHzwqzO~dAjH~xAkp@r~F_`Ks~Fo~BcQn`Bg~DnvFjp@nnE',
        'sibqHzu|zOfaFRzqCgkAobA_kCorCbcAwkGjR{w@jf@nfDvwA',
        'cu|mHbic{OjnA?jk@wmAjM_zCk_AwkL_yKgiBsyAfeDbuBnwCrrGv`E{nBce@gdBjqBfuF~rD',
        '_i_pHfs`|Ov_CkMjsAklBsmBkHsoAgw@gjDk~Hg~DcwAwpBz`DkWfpKvhK_yA~sAvzB',
        '{gooHnto|OraCr~F~gBkjHvVc{Ijp@{}BbiCkcDbcAg|EgmJbhFc`Ev`EksAstAjHnxEkWbwA_eArb@vtEz|E',
      ],
    ],
  ],
  [
    'Lake of the Woods',
    [
      [
        'casjHf}v~PfgC{|@veOzqWjvBzfAb`@bsMbzBjkJjqBfvC~oHvtEn`BfgCgaAnaDjbBrjF{@nfI_jAj~HcuGzpKciHrhGotBbfGgJvxC~sAjxA~Rn`GjqGjxFfxBfrEjbBbhPwe@~qGcfGrnI_yAsXcoErXccAgr@giBwpLco@{uAsoAgYwtEbnHc}CbcAc}CsDktC_eAsaCk{B_yAghEoZknKkbB{jDni@ccAbtEjHz@{r@cfGkq[kjCcgDoiEwhAooGgO{cE~iA{}BrsDfm@nyLkz@btEccAnlAkdAk\\gm@svJsaC{wJbcAscB_N{}Bg~DwfB_b@bfBwmAzTwbD_pCc`@gjIktC_g@ksAr`AcL~_A_eA{kA_SkgGfm@suC{fAg}B{fAkpJc}Co`GksAzm@{lCooGkqBwkB_mBvQox@fxB_DvxCfdBn}OztD~cDve@jzEbiCfsGr~AnqA~xAo~BjeCnyQzkAvkBzxBvo@zE~_Fj`CrcGzh@faFzuAnpDcLruColAbpBw_C~M_mGokIsyAsv@ocCb`@o}@fuAwmAvkGwkBb}CcwA{Ts~FwhK~oCkwIg^skMfxB{iGvkBfuAr{@rvEziBstArX{m@sl@we@rl@{m@oi@kbBni@_qJsmBc`E{}GgdG{h@v[c`@bzB?jyHwe@fsBooGssNkvBkn_@fdBsjUc`@g`DsjAkMotBjeHs~A~RgmE_bEkeCf~DweErv@kbB~tCkkEz}BoqFnaNktCnlAocCgm@kgBocCg|@_sDnU{`Ir{@{vCniEkqGf~Dct@nzD~z@ziBf~Dve@?vsCcuB~p@woErl@on@fsGwo@bzGolFbo@{aA~CwmFrjAwlIsjA{sBjhDcsCbo@gkF~~CrkCztDb~ObfBo|Cj_Ao_OraC_pCcwAfkZvVrpCvy@z@vwFwhKvpGw_HbL{{HbcA{yIfgCo}ErIwlInoBcpGb`@blDgpAbhKn{A~vBb`JcbNzkAkcDbo@_bJvy@oFzOzw@{r@~{Bn}@~nAfdB{^ziBsnDveEvG~mIjtCr{EvlI~u@jfEguAv_Cs~FgiLorCwmA{zAb|AoFn|CofDj`HoKvrFkz@b_CotGwcAocCzEoi@wwA_|Bz`Dz@bt@faF~aJjk@z}BwQ~{Bs~AchAonEw}HoiE{m@ct@sv@?cxCgdBzsG_]fvHvwA~dd@jsAvrK?vdCccAbgDfYbwAnqFr|Gvy@naNbuGrfCv_C~oC~dAf^riDc}CwdCojBo{A{yDr~Akp@{EstA{~D_oA{EomCjvB{rT~a@{m@r{@rwBjk@vfGznB_yAbiHsjPfvCgkAfOknAgOc}H{~DkwI_yAkgGnFovFnqAzm@vt@{sBniEovAw_CwaBvyEoZzc@ox@~lBn}@r{@znBbo@?kp@_lE{c@gyl@be@?f_Bn`G~iA{@fyIr|Q?nqKs|BbsCgr@nxErg@ffFj_AvaBfdBj\\',
        'ghvjHbt|_Q{lCk~CksA~p@btEbvIz{C~zJfxGncC~u@kWbLsq@cuBoaD~|Dc`JgaAgJs|Bk|DoeB_{@syAvLckBvrA{fAnF',
        '{s}jHzwr_QcoEgaFobArtAcfBoi@gpAreFnFnoBvsCj`CoZrcG~vBv_HbB~}AwsCnpD{TzsBriDfnLksAvkGjsAb`@fvC{iBj_AcsCnoLkuEoxE_xIsIsrGkeH{iLoi@_bEnF_{EroAzm@zc@gkA',
      ],
    ],
  ],
  [
    'Lake Mistassini',
    [
      [
        'ohmuHrcm~Lj|I~}Uz~Ib}MrXzeDjsA~sA_pCcwAc`EwxHwwF_hBgdLgkKcwFsdIwt@{jD_pCwwF{}BsyKo`BcV{fAnn@guA~tCwcKk_KjWg}BfiBwj@fjDjbG{c@wlD_mBohC_wGkkEsl@riD{iBw~@ooBnbAczBfrEvwKfvMr~FrtKvbDj}AzoSrf\\fmYnvUveE~iF{}BgTgyDs`Fs~Asv@gdB~RbrAfgCwBjbBrxIr~FnlAcGbiCn~BfxBk\\vkBz_Gn`BzsBrrBvo@~aEjmDvtEni@jdAfqCn{AbmAv|KrXvhAod@sDwrA~~HzbCbiCwt@jkEsxDjvBj_Afr@gTni@cwAo}@c`Efm@gpAffAzbCbLj_Fkk@zqCguArv@olPn~BzuFvdCv_R{qHblDrl@zqHgiBvyEbiCzmY~_s@bzBbfBolA{fKjnArb@jgBbsCzc@vmPsI~nA_tA{m@b`@raCc`@~{BkyCw|Kkp@{_GwkGs`F{uA_oF_jFgrEcuBkaEg^o`Gv_Cfm@kMcnC_|Bk_KocComCcrFgO_yA~xKgsBreA{}Gf^weEryA_b@gm@vQ{|@nwCs|GwpBgJoiEjrDggC~p@wvDkeC{lCb~@wbD_cBgjD?wyJg}BgyD_bEgxBgaAwbDkRoZrq@rsIjoMbhAve@~~CkRzuAfjDnlFruCn`GwQzTg^{`DovFb`@o}@jpEzeD~bGb_CcoEj`Cw|A~vBsg@vuBzTruCniJffPraH~rDniEzw@z`IbrKfm@feDkkJ{dLooBstAsdIgbC{zFsfHkvGogAwqIwkG{w@bcA_eFspC{oI_`AcwKgpFwwKglHw_HwaBkhI_~KciCzxB_Drv@zcEfiGrXvfBc`@z_BkkJwkBgdBclDkp@sbEox@bmArDfgC~xAzwEksAnvA_|BcB?geNolFooG_N_{O_mLkqVwnHskHgjDk{LkmDkfE{dLk`W_yAvQ?ssIccAogFcwA{Ys{@ogF{`Iw`TwnC_xDzc@gkAoqA_`FfOsdIfgCo`Gj_AjdAzfA~fOruCfzFbrAb_HfdGnaIrrBbmAcQwvDs_D_rGgoD_jPkbGs{Ooi@weEfpAkxArI_yA__D_ePz}B{m@n`Gj{GjbGnjVon@j{BfuArtAbcKzwYz{CvbDr{@_xNzkAzfAvwAsXgbM{s[cnCosE{zAo}@{Oc~JkyCoyLbfB{E~lB~p@?kiAksAg_BvBcrFroAweJnrCbfQvpBfqC{w@zrE~jCviHjsAvtJzoDjyHfaAjiFzzFr|G~RnfDn{AjqB~oMb{DkyCvmA~yHzfFn`Bb}C_`KctEgiBve@fObkBzwEjWncCbt@bcAngArpCblI~~CbrA~a@~qBf{Hb}H',
        'kdfuHzby`M_v@oP_b@nd@cLrhB~a@by@fvCngAj_Fz_GzkFbfBk_PggR',
        'gyjwH~me~L_eKknPrh[vao@n`Vrr[fpAvo@~a@w_Cc[ox@g~DguAwk`@o_m@gpAweE',
      ],
    ],
  ],
  [
    'R\u00e9servoir Gouin',
    [
      [
        's`ffHbbjcMn~BsxIfr@fvCwqDziLcQrsNzw@jvBr{@nPz{Ckz@raCzkA{`Drg@sjFjyCknAbhAksAf_Gk|DfaAgaAbyEo`G~aJc~@~tCgc@bsHzkArwBbuBfh@bfG{|@vdCkvBnrCwfGztI_nDfdG~pE~dAbzBw|A~u@s~FgbCkeCzT{`Ib|KknFznBwBjeC~sA~sAfxB_oAni@bj@_|BrdDcxCv|ArjAruCv|Arv@vkBcmAnnEnn@jbBntBcBvt@smBnd@_vE_yAwhFncCssDcBgxB~dA{@r{@ni@ja@~lBgkAj`Ms]jsAr]k\\rtA{{MbpBgiG~oC_tAzuAgxBv_MsmBb~@{fFwj@k_Af^zOjjCr~F~_Kw|FsiDsg@jxArpC~vBfoIjmDjnFstAjk@cmAg^gjDk}A_l@ni@wwAzoDvbDgdBvbNrdIroAvy@wvDvnC_yAb`@obAoUclDncC{r@~aEfr@_eAfm@ka@rbE_zC~z@k\\zjDziBfm@n}EwG{fAf~Ds~A~McqD_eA{iGjHweEngAnoGjwD~rDg_BfuAzEr|QveEv_CbaBgxBjvBs~AnPsmGcuB{w@wkB_nDzpAs{@wL{zA_rBwzBzm@_yKbj@?spHwe@oqAwhF_fCsxDovF{rJ_|B{`Df^zuF~nFzzAjoCfr@fgHczB~k@vVjiAvhA~p@vt@gYn}@goDfdBn`Bsv@jrNjbG{vCzxB_]raCf_B~lBfdGr{@ni@~gBgTcQoyGffAsjAnlAkMbcAni@ve@j}AcfBf^sX~p@fuArnDbo@jvG{uAjoHve@neBwe@ve@o}EgfFciCos@otBzsBjeCzgCnoLnkDjvBzsB{w@vy@c~O{yDv|AjrDfmEreF_Sr]khDkHkyC{zAoxEomH{`DfE~sActE{fAk|Dj_A{{CwB_|B{w@klB{iBw~@oi@r`FwGbxMwkBckBwVoqFsmBgEs~A{nBveEczBfOsnDoeBguF{{CgcEglCwVooBzfAvVweEohCwhFox@cy@_g@z_B{uA{fAkhDkqGve@ce@jwDnpDvmAcBsl@kmDjmDc_CczG_dIcQkoCzh@?~~CzyDrjAbVn}@cj@nF{_Bgm@w}CcfGkdAce@od@zh@smBocCwe@kjCodEg_B_SnoBkpE{@opDk_As|B{`Dw[sXgr@~a@syAfuAvj@oFscBotBg{C{iBkkJwy@wkLrg@wfBrg@nqAznBjk@n`BgaKfpAoyBvmAgJ~{GvzLrvEzjDbcF~z@j|D_rBbiCjiAroAjRzc@k\\sXobAg~D{pA?sjPni@?fuArcGfaFwcArX{`DcqI{uFc[{yDvwAsdDbtEneBvt@v`EneBnPrmB_rBjbB{sGvhAg_B~~CkbBbt@saCf~D{w@~M_rBg~IooL_b@ocC~a@ct@ntBn{AfjDr~Fj_A_jAbfB~iA{fAskRzToyGrxDrq@',
        'cfmhHbjjfMsoA?j_Ar|BfpUfs[nhCn_@jwDcrAbrPwfQoUwo@{zFf_B{zKzpKco@s|Bbo@_aCo~BomHoKb|Akk@bGkp@cy@gm@kkE{w@z@o}E~tCox@kCwy@wdCccFgvC',
        '_eqhHbrpfMw_Cs|G_Sj_KzkFfcOfY~dKbwAb`EzlCjbBwQwjEsdIwda@',
      ],
    ],
  ],
  [
    'Lac Seul',
    [
      [
        'wtkrHfbmtPoKobU_yAgtN_bEsnIvjJstA~sA_v@ni@kvGntBk~Hoi@o`GciCouDctEjWwe@wpBcwAkM_v@{gCvGwkQ_jAkrDsbJ{oIoeBgwEkbBf}BbQrbOwkBnyQcB{gH{lHssXo}@szMgpAgiBwe@cbI__DogActEwlDgaFgyIvGw~Jc`@wbD{qCwvDc`@spCni@_kR_tAwzBz{HrrG~a@ryAg_B~oCfm@rtAsaCrtA~pEv~Jjp@ziLfaAjlBv_HztDn}@vbD~yCbfBvpBviH_b@vlDjnAvj@r{EwaBr~AojBfvMooBfaAfdB?z`Ifc@joCf_BznBbzBb~@z}BbBbqDwdC~gBgkFn}@{yNchA_{ObBooGfsBwmFnfDbtEvVzvCsg@rm[{nBngKroAbnMkHbmFgfAjiAwtErtA{qC_xD_eA~Hwe@vt@ve@zmEooBbrKnZfvCryAbnCbkBns@fsBgYrrBksAjkO~hDb`@v_C_bJz|EkvBjoCzcEj_AntGz_Gj|DnvKrDryAotBnxEolAsjAj\\g~Ik\\cuBsaC~f@grEo`BwwAbQgr@vqIotBkk@vGb|FjnAr{Ev_CwpBvkBf^~u@r|B{c@zeDsaC{pAj\\vyEnzDjdPnU~dPk\\rg@gdBrI_wBccAct@rI{TvzBzw@biH_b@nvAssIgT{`Ini@saCstA{h@~kErXrmG~xAjiF~~CfdBr{EngAjeCfqCwBnoBweEw[soK{vCgjDzc@{fAz|EnFftDco@fh@ocCzJwaBgYw`EgsGotBrzMw_HrpRooBn`Bs~Fwe@_SksAbqDkxKfaAgeSf^wy@~dAwVf{CrDvhAopDzlHozD~u@oyG_kC_~FkyM{`N_b@wkB~a@ogAncC{ErrBrl@fvHjuEn}EjdAnlKoqFn`B{Yr~Aj\\bL_kHjdA{}B',
      ],
    ],
  ],
  [
    'Rainy Lake',
    [
      [
        'csrfHnbiuP{TfqRvmAn_O_b@zqC{iGzaKs~A~uEkbBvo@cnCcpBfOofDjqBkyHvpGs|LnUcnCgm@ovKfm@c_Czh@vtE{@{uKwj@k_F_hBcaBwbDw~@vB{oIgsBkyCk_Aj_Fc`@~l`@k\\j`CglCboEnKz|JgdBgkAg^wdC{zAr{@sXr~Afr@fbMg^zgMrv@fwEbwAgOzw@cpBj\\k}FzuA~}A{fAzlRgvCcsCkbBzfAckBrwe@gpAku@ocCsaHksAziBzc@nbK_eAnx@crK{c@bfGctEb`@wqDg^od@on@fm@olAcrAsrBjtCgpAz^wqD{kA_dDnmRsyA~dA{w@naDksAziLrIjxAjqBvkBoi@ftIw|AkiA_|BsvJzw@{lHruCseKwGs}DwwAoqAgr@ftDo`BbmAgaAscB{T_zCwhAr`Agr@rgJgvCofIcQopI~dAs{@oFkbBkbGkfEoZwy@foIs`Aj_Fg_B?~sAjcIwzBfr@sq@bLopIz}BspCznGn`BnZkcDn~B~lBjmDriN~~CwnCb`@cpBsXgbCggHwhFclDwjJjW_v@jsAsg@zzAvzGfpAbfBbfBrq@sSwaBnrCcrF{@oqAknAozIcqD{iLoi@sjFzzAwsCnfD~oMni@?{}B_ti@jmD~sUr~AscBf^_zCve@?bLrkCzkAnlAzr@gw@{r@wkGfm@wbSvVsyAvbDbo@j\\{aAw|AgrEsxD_mBsXgpAnZgh@zwE?z`DgdQbrAnlAfr@vrFvbD_tA?kvGbcArXj\\j_AoKr}Nb`@vsCjvBjdAgm@gse@nU{r@jvBsg@~~Crg@ni@{qCoi@szCrpHruC~f@ojBfm@~z@vbDzaArXvrAs~FbjEkvB{r@kqBnZocCnfDbrArlJcwAr~FbwAnaIcwAnmHr{@jiF{fAv{D',
      ],
    ],
  ],
  [
    'Lake Champlain',
    [
      [
        '{afmGfkg~LbuLbaQfuA_tAfjD?z`NvnHz`DnZbiHotB~gBbcAvnHoU~{Bw`@f{C_uC~{Bc`@blIr`AniEciCjpE~Wj_A~xA_yF?sjFbtEgdGksAwnMjpEoiOsb@_v@j\\jHfaAznBntBkgG~WgvR_vEwtEvy@_jAsdD_bJooLw}CrcB{`NjsAckBzfAo{K?z@zfAfdBnx@brFrg@olAzc@gjDcLc}CkdAwhF~eC_eAklBgdBkk@{zAbe@we@zgCct@vj@cwFvhAcrAsI?be@giBwGsmBrv@o}@caBs~FbL{}Bc`@wt@sjAbLkiAfgCwrA_b@whAwkBbVc}CfeDsaCo}@k\\{}BcuB_oA_jA{@ocCvnCkwDjWgxG_cB{`Ic`@sXc|Ak_A_b@wtEni@g~Nk|D~u@stAvhAwVfrEnjBb{D~Rfr@g^ni@cgDb`Ej\\zzKoqAjbBgm@?gm@gdLoqAozDs~A_|BsnDkeHc}CkwI_xIzfAchAwy@gkF~aEojB~~CnyB~~Cka@vhAja@n}@bwA{@bfBo}@jz@czB{h@n}@vcFz`Dz|ErdDnlAraCo~GbzBgObzLjbBvkBoFraCgw@ggCkmDziBzE~{Gb|FvkBbo@z`Izc@rmL~rDb`Ez@vy@s{EvnCbj@z@fkA_hBrnDjsA~hD?rcGvnCkiFztDox@~gBk_FfmJ{h@jp@~f@?jnAct@fr@{iBcj@vt@~}AjvBroA~jCfc@ntB{h@b`JrzCniEfm@bwA_q@f^stA',
        'gwpoGfmu~LneGskCrg@_rB_mBgtDsmB{aA_|B~a@zTr~FgaAoPczBwxCozDsg@wbD{gCknAvB{kAj_ArfCjfJrv@by@ztDfkA?oi@v|Avj@ryFg@',
      ],
    ],
  ],
  [
    'Lake Abitibi',
    [
      [
        'czwhHrkjhN_|BbwAgpA?wy@_mBvVwxCwnC_lEokDbdC{rEgw@ciCgtDnx@{pFbzB_oA_N_fCsiIokXr~AshBzzAbj@fgCbsCz}Bkf@wy@_xIfaAcpBv|A{@faKfdBv|AvcAfuAvrFnrHozDr{@_sDrrBk}Ab[gfAgJgmJc`EwoJjMglHoqA_cBwnC~a@k_F_aHo`B_`Ak\\{}BvQknAriDwo@b~EwkGvaB_v@{h@c_CruCczBz}BskHnFsjFciCgwTfaAcfB~~HvxCb`@vpB~dArq@fvHkp@jjCgaAjnF~bBzwEk|IzxBc_CrD~mDjvBwe@~dAbmAj\\jeCco@zfP_yAwrAwpBguFk}Ac|AwmAr`AvmAb}HwsC{wEgvMcuB_mBwB{iBz|@wmAzsB_b@ziGr{@ziQcrAroFbL~dAr{@vVnqAssD~_Ao_@vy@vhAjMnfDsDztNg{CniJ~p@nmHgaAb|AcuBwy@_v@n|C~RjtCrmB{kAzzA~hDvVboEce@fnQolAvnC{`IkWwyEk`CooBzaA?fgCjqBjiAjmDzh@bo@r{@_NftDsmGcVjbBvyEoKvy@gvCrSckGgw@wqDkfE_nDr~FblDnfDvhFc|A~jCfpAvy@vbDggCfqHksAjyH',
      ],
    ],
  ],
  [
    'St. Lawrence River',
    [
      [
        'kemkHbjdrK~gBnb_@rpM~~z@nbAntQrzMjhq@fhOzmm@jpJzun@~|DfkK~dA~vVnzDb`JryA~gLzuUzww@vo@jeRbaGncMfaArfMbvIzcTv`EbwFrv@f}LvpBjnFbjJ~uJrwBjnFzxBr_NbzB~oCj_FnqK~W~rNfh@zsBjoCvzBbvIrmVfyIroPrvOzbRjrIvxRfaKjvL~lBbhFzbCfmOj~Rr_SnjBrl@bqD{^vaBbhAbwAbgDnld@vth@~~MrfRns@jpE~yCn|CfpAf_GfyDz~D~qLrwBv`Er_DrnIneVrsDfcEbbNzwJneQ~yRbqSzs[jsAvwKj}FbxWjxFjeH?f_GzbC~bG{m@fxGb`@fnBb~EzoI~_Aj{G{JfxQvmAfiGfoI~eHzfAfpFj|DnnJfaUbloAoK~`HctEzrO~HvdCzeDzkFz{CfyIznGvdH~dAvpQnsEzaPzcObbIbnCjkEfvCvdWj_FzbRnuIzwJjkJjiUfhEoFfpF~_K~xFfi[fEvoE_v@~oCnyL~aTr~A~jRvt@zdBzuA~iAveEz|@voEvvDvvIsD~gBnbAjvGneGf`Sj~\\vdH~_FrgErq@v{Do}@btErtA~tCfyDfsGndEf|EjCz_Gs|Bz_B?~eCneB~iAjnFstAjiAja@f|Eku@ndOvmArfHzfFn`GvaG~|NvQbeEbpLjtMflCryFjnArrGkHz}QnbFzlMzxBnnTbsCfkF~z@zhEb{Dzm@npDrxD~vBjdFzjIvo^zzAbgN_mGkuJwnHowWkwIkkEouDstFcj@s~FknF_cLoZ_zC{fFobPoPskC_xIoiJgm@kqGsDkvQg`D_dI{dGn{FgvC~nAkbBod@wwAfm@jiA~eCszCvmKk`Hfqk@kcIfvHbL_|BrkCwxCzfAkmDw`@_bT~nAo|CbsCkcDvy@{iGfEw~J_yAgpK__DwoE{aA{aF{hJocHwjOs}SweEofNczBopb@ogFktMc_HwiHk|DwfB_qEo{KkhDokDc{NwjJcyEojBgwEon@{gCk`Co{Aw~Ok{B_uHsvO_`F{_Bbt@opIoh\\sfCgyS?_cQo{AgiGgvRgkZ_{@keCsl@glH{vC{yI{m@{zFk{BoqFsbOc{DsiDoxO_tAs{OwrAscGweOo_Yvj@wfL~sAk}F?wbIgtIwbg@g|@oaIwo@kvV{bHs|Qwy@soActJs~Fgw^cvl@cfBwcF_{EwbXgxB{_Gg`Do}EwsRwvN_bEkdFwoTknK_|BcgDsuHg|@{_Bw~@jxAwlDcnCcbI_cBopSwbDcwK_lEofDg`IkWcaBgh@ocHseKcwArl@ccAguA_Dc`EouDovK{qH{tI{eDwiHsiNgkFkxKcoJ_`F_eAshBrI{sBc`EcyOc_C{~D_gEgiB_g@{}BzrT{uArpCg{HfaFgzAzsBsv@v}C_eAzoIccAzqCbpBrtKk_A~vLclDneL{wEndJ~f@~_Fs|Br`A_]ngAsjAfbHk\\z{H_tAjuEkf@vfLjf@~wIzE~b[ni@bhFnmCfxGjHnqFsoFbbDwj@{tNo}@swB_cBoUwhAvkBcwAr}N{yDnxObj@fxQw_CgcObaB_lTfnBkmIce@_gEnPw}CvfGskM_XgmJfrE_|e@{uAkgGnPcsC~}FsvOjqBcdM~bGg_Lg^sb^beJoaS~pJ_eKn_@_fMfkAkuEw`@_eFowMojQk{Boi@?gjDccFgyIkxAg}Gs~KwfGgfKclNstFs`F{wE_I_rG_|B_pHknFoZgw@vo@ssDwhA_fHc{DsdD_pW{lHckB{uA{zAc{N_oAc|A_zC{|@ocCs~Kk_F{iLcxC{xBk_Aws\\kiAjiAoPnnEcmAv~@c_C{fKg`Dns@g`D{|@skC{xBs~A_|Bk}AssN{`D_jK_iDkvGs{JjoCkxAbwArtAg_G~`C~RfqCgwEjyCcLbaBzkAjnFvcKkM_dIgwEcaLksAgtScmAsoFwkGvy@nAzkKszCbdHwe@?ve@_aM_tAw`E?kpEwnCocCkhDsl@o`BksAjdA_yFcrAkgBsaCkdAbo@goDkf@kfT~nAofSgJwcA_fCcqDseAksF_g@sxS~f@{uAwmAweEcVosEjHg}[kz@_zCojV_sX_xIksAsgE~MohCjdAsxIwzBgtIsxIojB{OgsGfiB{_BoPonEo`B_mG_vE_oAgsBo_@sfCfbCk`HcwAkqBkzJ_{E{kAk~CkwDfpAkbG_nDszCoqFgdBcdR_tAskHwmA_|BsiI_wGgoD_{EscBgnGk}AvhAwuBbGfeDk_K?s~FrjAw~EnUsbEo{A_bE{c@_g@ku@rIwVb|AreAvaLwzBrsD{uAbt@gnB_g@wwAguAwiC_}DgbCowHnAswBrv@cfBjmDku@fuAf^zYg^~gBggH_rBgoSbLksFzgCw}HrS_pM{|ErmBscBgJ_N{lCfdBjk@~p@wt@fEcfBk\\gdBgbHsaHjtkE??bvI',
        '{xlfHvalcLz_BreA_q@_aHgnBgh@kCjlBvcAfvC',
        'sem`HzdslLjlBzwEzw@fr@buBbLni@_uCsNsrB{tIcpLr]n`L',
        'g{_~GvxsoLv}MrbTzsGn{PjrDnvF~lB{aA{TodOwjE{jNszHguP{jIgbHkxA_b@w~@nd@_{@nkDfh@bfG',
        '{f~uGjdt_MnoL~zTzfKrfHz}BnaDrnD~eMrg@veOnkDn|CbnHfgR~sAw|AfEsqEogFclXzO{eNzgCsaRc`@s}D{sBkgB_cBg~DovK_DwqD{uA_uCglC_dDc[okNg~Dco@~H{Efw@bj@ztD',
        'gt~tGzkuaMcGogKs~A_`K{{CsqEgaKskHgsBorCowC{qH_g@fE{Jv_CzfAriIwGfkFvbD~sKjiKn}OboEv~EjsAvGvt@wiC',
        's_`tGblxaM{bC~pJka@jaJzw@r`AjdF_`FzTsqEo`BkaJkk@?',
        'sdttGjddbM{}BonEwcAvG~_ArfHf|@zpAjsA_`A_NwpB',
        'wwssGrzpbMv_CzwJoK~pOvzBvtEbpB~MbwAwhAnZguA_I_lJkbBofN_rGklL{bCstAnn@zfK',
      ],
    ],
  ],
]

export const LAKES: readonly Lake[] = ENCODED.map(([name, polygons]) => ({
  name,
  polygons: polygons.map((rings) =>
    rings.map((ring) => decodePolyline(ring).map((p): LngLat => [p.lng, p.lat]))
  ),
}))
