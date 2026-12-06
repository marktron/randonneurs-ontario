/**
 * Lake outlines for the season map: the Great Lakes region, clipped and
 * simplified from Natural Earth 1:10m lakes. Natural Earth is public domain
 * (naturalearthdata.com). Source file:
 * docs/plans/year-in-review-reference/lakes.geojson, in the same feature order.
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
      ['ccozG~_ubOfxBnqFrg@v|FcwAjpE{}Box@sdDzvCcaBfrE?k~Wf_B_cBrXsyA~aEgT'],
      ['{cxzGb{{cOziBr_DbhArvEjz@ntLocCniJwe@bhFg_BzxB?chs@b[zlC'],
      ['_`yzG~kseO~p@juE_q@~tC?kkJ'],
    ],
  ],
  [
    'Lake Michigan',
    [
      [
        'khpvGroldOvvDnpDb`@~{BoZjaY{w@nlFzh@?n{F_dIfc@jnAziGrtFvbIjdPz~DbdCjdFbj@~dFkf@niE_~AjtC{xBveE{lHneBcoTnfDvxCfpAvxHwBzd[rg@fsGn}J~f^biCvoE~rDvsCrjFbo@nrWcdC~xPzzAvqNzcEzwTvxMs`P?geI{m@glCsjAolAnZct@~}AkwwB?{_BgkAkmIfkA{fF{YkfEzYsl@gkAwVfkAonE?~z@ccFksAooBkk@jH{@z}Bs|BjkEcat@?nUssIksA{zFbzB{wEguAw`E~a@cdC~oCccF~dAkuTvnCkhIncCs|Q~mIkoMbqD_fCzzAsnIzfAoyBnoB{r@rrBkvBnoBooG~dKkf@',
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
      ['ccozG~_ubOfxBnqFrg@v|FcwAjpE{}Box@sdDzvCcaBfrE?k~Wf_B_cBrXsyA~aEgT'],
      ['{cxzGb{{cOziBr_DbhArvEjz@ntLocCniJwe@bhFg_BzxB?chs@b[zlC'],
      ['_`yzG~kseO~p@juE_q@~tC?kkJ'],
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
      ['gx|yGbbaaO{sBv`@wtOvxHc|F~{G?ctJjlBffAjdAwlDnbAwy@fpKc_Cv`EsaHjsAzY{TvdH'],
      ['s_rzGjaobO~lBv{DosEbVgYwbDs~AnZ?c_Hj_FnsE'],
      ['kwwzGjmc`On~BrjAfoIfzAz|@znBroFgTbbDg~D_NzrE_zMbyJc`EfE{}GgyD?_fMrg@gT'],
    ],
  ],
]

export const LAKES: readonly Lake[] = ENCODED.map(([name, polygons]) => ({
  name,
  polygons: polygons.map((rings) =>
    rings.map((ring) => decodePolyline(ring).map((p): LngLat => [p.lng, p.lat]))
  ),
}))
